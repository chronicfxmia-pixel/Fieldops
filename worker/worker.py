"""FieldOps background worker.

Watches the auto_takeoffs table in Supabase. For each run:
  1. scan   - downloads the plan PDF and runs the takeoff setup scan. If the scan has questions,
              saves them and waits for the user to answer in the portal (status needs_answers).
  2. run    - runs the duct takeoff, uploads takeoff.xlsx and the review page to the
              takeoff-results bucket, and saves the totals (status done).

Needs two environment variables (set them in Render, never in the portal code):
  SUPABASE_URL                 https://<project>.supabase.co
  SUPABASE_SERVICE_ROLE_KEY    the service role (secret) key
Optional: POLL_SECONDS (default 10), RUN_TIMEOUT_SECONDS (default 1500)
"""
import json, os, re, shutil, subprocess, sys, tempfile, time, traceback, urllib.error, urllib.parse, urllib.request

URL = os.environ.get("SUPABASE_URL", "").rstrip("/")
KEY = os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "")
POLL = int(os.environ.get("POLL_SECONDS", "10"))
TIMEOUT = int(os.environ.get("RUN_TIMEOUT_SECONDS", "1500"))
TOOL = os.path.join(os.path.dirname(os.path.abspath(__file__)), "mech_takeoff")


def log(*a):
    print(time.strftime("%H:%M:%S"), *a, flush=True)


# ---------- Supabase over plain HTTPS ----------

def call(method, path, body=None, headers=None, raw=False):
    h = {"apikey": KEY, "Authorization": f"Bearer {KEY}"}
    h.update(headers or {})
    data = body
    if body is not None and not isinstance(body, (bytes, bytearray)):
        data = json.dumps(body).encode()
        h.setdefault("Content-Type", "application/json")
    req = urllib.request.Request(URL + path, data=data, method=method, headers=h)
    try:
        with urllib.request.urlopen(req, timeout=120) as r:
            out = r.read()
    except urllib.error.HTTPError as e:
        raise RuntimeError(f"{method} {path.split('?')[0]} -> {e.code}: {e.read()[:300].decode(errors='replace')}") from None
    if raw:
        return out
    return json.loads(out) if out else None


def claim():
    rows = call("POST", "/rest/v1/rpc/claim_auto_takeoff", {})
    return rows[0] if rows else None


def update(run_id, **fields):
    fields["updated_at"] = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
    call("PATCH", f"/rest/v1/auto_takeoffs?id=eq.{int(run_id)}", fields, {"Prefer": "return=minimal"})


def plan_file(plan_id):
    rows = call("GET", f"/rest/v1/plan_files?id=eq.{int(plan_id)}&select=id,name,path,company_id")
    if not rows:
        raise UserError("The plan file was deleted.")
    return rows[0]


def download(bucket, path, dest):
    q = urllib.parse.quote(path)
    with open(dest, "wb") as f:
        f.write(call("GET", f"/storage/v1/object/{bucket}/{q}", raw=True))


def upload(bucket, path, src, content_type):
    q = urllib.parse.quote(path)
    with open(src, "rb") as f:
        call("POST", f"/storage/v1/object/{bucket}/{q}", f.read(),
             {"Content-Type": content_type, "x-upsert": "true", "Cache-Control": "no-cache"})


# ---------- the takeoff tool ----------

class UserError(Exception):
    """A problem to show the user as-is."""


def tool(*args):
    """Run one of the takeoff scripts; returns its printed output."""
    p = subprocess.run([sys.executable, os.path.join(TOOL, "scripts", args[0]), *args[1:]], cwd=TOOL,
                       capture_output=True, text=True, timeout=TIMEOUT)
    out = (p.stdout or "") + (p.stderr or "")
    if p.returncode != 0:
        log(out[-3000:])
        raise RuntimeError(f"{args[0]} {args[1]} stopped with an error")
    return out


def safe_name(name):
    base = re.sub(r"\.pdf$", "", name or "plans", flags=re.I)
    return re.sub(r"[^A-Za-z0-9 _-]+", "", base).strip()[:60] or "plans"


def scan(work, run, pf):
    folder = os.path.join(work, safe_name(pf["name"]))
    os.makedirs(folder, exist_ok=True)
    pdf = os.path.join(folder, "plans.pdf")
    download("plans", pf["path"], pdf)
    jobdir = os.path.join(work, "out")
    tool("setup.py", "scan", jobdir, pdf)
    setup = json.load(open(os.path.join(jobdir, "setup.json")))
    if not setup.get("supported"):
        raise UserError("This PDF can't be read automatically. It needs to be a vector PDF with selectable text "
                        "(not a scan). Use the manual takeoff tools for this set.")
    qs = [dict(id=q["id"], text=q["text"], options=q["options"]) for q in setup.get("questions", [])]
    return jobdir, qs


def summarize(jobdir):
    d = json.load(open(os.path.join(jobdir, "duct.json")))
    rows = d.get("rows", [])
    new = [r for r in rows if r.get("m") and r.get("scope") == "new"]
    removal = [r for r in rows if r.get("m") and r.get("scope") == "removal"]
    read = [r for r in rows if r.get("how") != "carried"]
    traced = [r for r in read if r.get("lf")]
    low = [r for r in new if r.get("conf") == "LOW"]
    fits = d.get("fittings", [])
    devices = [x for x in d.get("devices", []) if not x.get("existing")]
    return dict(
        duct_lf=round(sum(r["m"] for r in new) / 0.3048, 1),
        duct_sf=round(sum(r["m2"] for r in new) * 10.7639, 1),
        duct_lb=round(sum(r["lb"] for r in new)),
        low_lf=round(sum(r["m"] for r in low) / 0.3048, 1),
        removal_lf=round(sum(r["m"] for r in removal) / 0.3048, 1),
        labels_read=len(read), labels_traced=len(traced),
        fittings=len(fits), fittings_lb=round(sum(f.get("lb") or 0 for f in fits)),
        air_devices_new=sum(x.get("mult", 1) for x in devices),
        equipment=sum(e.get("count", 0) for e in d.get("equipment", [])),
        plan_pages=len(d.get("profile", {}).get("plans", [])),
        gauge="assumed from duct width (no project spec given)",
    )


def process(run):
    pf = plan_file(run["plan_file_id"])
    work = tempfile.mkdtemp(prefix="takeoff-")
    try:
        jobdir, qs = scan(work, run, pf)
        if run["status"] == "scanning" and qs:
            update(run["id"], status="needs_answers", questions=qs, locked_at=None)
            log(f"run {run['id']}: waiting for {len(qs)} answer(s)")
            return
        answers = dict(run.get("answers") or {})
        answers["title"] = safe_name(pf["name"])
        ans = os.path.join(jobdir, "answers.json")
        json.dump(answers, open(ans, "w"))
        tool("setup.py", "answer", jobdir, ans)
        if not json.load(open(os.path.join(jobdir, "profile.json"))).get("plans"):
            raise UserError("No duct plan pages were found to take off with these answers.")
        update(run["id"], status="running", questions=qs, locked_at=time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()))
        tool("job.py", jobdir)
        base = f"{run['company_id']}/auto-takeoff/{run['id']}"
        upload("takeoff-results", f"{base}/takeoff.xlsx", os.path.join(jobdir, "takeoff.xlsx"),
               "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
        upload("takeoff-results", f"{base}/review.html", os.path.join(jobdir, "viewer.html"), "text/html")
        update(run["id"], status="done", summary=summarize(jobdir), excel_path=f"{base}/takeoff.xlsx",
               viewer_path=f"{base}/review.html", error="", locked_at=None)
        log(f"run {run['id']}: done")
    finally:
        shutil.rmtree(work, ignore_errors=True)


def main():
    if not URL or not KEY:
        sys.exit("Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY")
    log("worker started, checking for takeoffs every", POLL, "seconds")
    while True:
        try:
            run = claim()
        except Exception as e:
            log("could not reach Supabase:", e)
            time.sleep(POLL * 3)
            continue
        if not run:
            time.sleep(POLL)
            continue
        log(f"run {run['id']}: {run['status']}")
        try:
            process(run)
        except UserError as e:
            update(run["id"], status="failed", error=str(e), locked_at=None)
        except subprocess.TimeoutExpired:
            update(run["id"], status="failed", error="The takeoff took too long. Try uploading only the duct plan sheets.", locked_at=None)
        except Exception:
            log(traceback.format_exc())
            try:
                update(run["id"], status="failed", error="Something went wrong reading this plan set. It has been logged.", locked_at=None)
            except Exception:
                log("could not save the failure")


if __name__ == "__main__":
    main()

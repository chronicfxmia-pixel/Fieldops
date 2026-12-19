# Mechanical takeoff

First-pass HVAC takeoff from a PDF drawing set: duct by size (length, surface, sheet-metal pounds), fittings,
air devices, equipment and insulation area, plus a review viewer that shows the estimator only what needs them.

It does the slow part of a duct bid (measuring every run and turning it into pounds of sheet metal) in minutes,
and hands the doubtful items to a person instead of guessing.

## How it works

```
py scripts/setup.py scan out/JOB drawings.pdf          # reads the drafting style, writes up to 4 questions
py scripts/setup.py answer out/JOB out/JOB/answers.json  # your answers -> profile.json
py scripts/job.py out/JOB                               # takeoff.xlsx + viewer.html
py scripts/job.py out/JOB --review review.json          # after reviewing in the viewer
```

1. **Setup** works out, per page: imperial or metric; size labels ("18x14 SA", "300 x 200") or piece tags with a
   schedule ("N1-11"); which line styles and colours are duct; whether the title-block scale matches the drawn duct
   (it measures it); demolition pages; which airflow callouts mark a device. It asks only what it can't settle.
2. **The runner** traces each label to its drawn duct pair, follows it through joints, carries the size along the run,
   and counts fittings, devices and scheduled equipment.
3. **The viewer** (`viewer.html`, open in any browser) opens on untraced labels, LOW lines and LOW devices. Accept,
   reject, type a value, or measure on the drawing; totals update live; export your decisions back into the Excel.

## Excel sheets

Summary, Equipment, Air devices, Fittings, Insulation, Duct by size, Every label (with how it was measured and why),
Rules. Every row has a confidence: HIGH (counts where two sources agree), MEDIUM (measured from its own label),
LOW (carried, assumed, or one weak source), CHECKED (the estimator decided in the viewer).

## Tested on

| Set | Drafting style | Result | Check |
| --- | --- | --- | --- |
| Worcester fire station (US) | imperial size labels | 2,670 ft traced duct, ~12,600 lb sheet metal | 20 random runs checked against the drawing: total within 0.2%, 18 of 20 runs within 10% |
| Hopkinton fire station (US) | imperial, duct drawn as boxes | 33 m duct, 834 lb; 3 new diffusers, 28 existing kept apart | crops checked |
| Kisii Cancer Centre (Kenya) | metric, systems by colour, wrong title-block scale | 2,357 m / 2,356 m2 duct, 359 devices | tender bill ~7,000 m2: the 6 public drawings cover only part of it |
| Deboleka (Poland) | piece tags + schedule | 32 of 80 pieces, 29 anemostats | anemostats match the plan tags exactly; lengths ~20% over on pieces found |

All checking so far is the builder's own, not an estimator's.

## Limits

- Vector PDFs with selectable text only; scanned sets / outlined text are not supported.
- Gauge is ASSUMED from width bands unless a project rules file (`--rules`) gives the spec.
- Not measured: riser length (set it in the viewer), flex runouts, hangers, dampers, piping, controls, TAB.
- Fittings: geometry assumed from standard proportions, kept out of the duct total; recall is partial.
- New drafting styles may need a fix.

## Requirements

Python 3.10+, `pip install pymupdf openpyxl pillow`.

`scripts/takeoff.py`, `report.py`, `weight.py`, `count.py` are the original Worcester pipeline (part-plan alignment
across sheets); `setup.py` + `job.py` are the general path for any set.

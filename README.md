# Cross Plate

Serve the directory over HTTP and open `index.html`. Fit the single or mixed demonstration sample and select a second phase. Advance the first front four times. Dry the plate and turn it to run the second front. The raster remains in the plate's coordinates throughout development. Forecasting displays both possible samples and leaves the mounted plate in place.

The dye PNG is 16 × 16. A dye spot at plate `(x, y)` maps to column `1+x`, row `14−y`. Red is 19 times the mass at that spot. The separate front PNG places front x on row 2, front y on row 4, and marks drying and rotation at `(2, 7)` and `(3, 7)`. Both front columns use `1+distance`. Exports include the full development CSV, physical state JSON and a replayable shift archive. The compare input reads native PNGs, treating transparent pixels as missing.

Run `node --test` to check the model and original formats.

## R preparation sheet

After a plate is developed with both axes fully run (the fixture is the **mixed** sample with the **split** second phase, ending at Q `(3,3)`, R `(3,9)`, W `(8,6)`, mass 4 each), the preparation sheet opens. Pressing stays disabled until both original axes genuinely reach 12/12, and neither forecasts nor reopened mid-development plates ever show a collection strip.

Each original spot is treated as a unit square centered on its plate coordinate, with every co-located dye component kept separately and spread uniformly over that square. The single fixed-width, translatable diagonal band is `c−9 ≤ 3x+4y ≤ c`, with the upper edge `c` stopping every half grid from `89/2` through `48` (the fixture rests at `47`). The transferred fraction of every component is the band's true contact area over that spot's unit square, computed exactly from the trapezoid distribution of `3U+4V` (`U,V` uniform on `[0,1]`); a tangent edge is line-only and transfers nothing, so a corner graze is neither zero nor a whole cell. All arithmetic is exact rational arithmetic in `src/rational.mjs`.

Only three half-grid landings are deliverable against a clean collection box (newly collected R ≥ `5/2`, R at least `4/5` of the take): `c = 45.5, 46, 46.5`. None dominates another — more R always costs more W and lower purity — so with no preset priority the bench picks the Pareto-efficient landing with the least contamination, `c = 91/2`, which takes R `5/2` (exactly on the line), W `1/6` and no Q at R purity `15/16`. The press happens once; the landing then locks and the same plate cannot be repressed elsewhere. The strip and the remaining plate both render the slanted contact edges, and the reconciliation table proves per component that strip plus residual equals the original mass.

## Receiving box

The receiver first selects the shift's box, then enters or imports that box's own independently measured empty-box Q, R, W readings. Until the current box has readings its call stays pending; switching boxes forces a fresh review, and an old photo match or an earlier shift's pass never qualifies a new box. The review predicts the three box totals and the real mixed purity: the box's own R never counts toward newly collected R but always enters the purity. The same strip can be reviewed before pouring against the preset clean box `(0,0,0)` (release) and the box holding W `1/2` (held, purity `15/19`, short by `1/95`). A strip can only be transferred out when the selected box passes. The handover export restores the original development, the real press, the transfer out and every residual amount alongside the current receiving call; legacy `cross-plate@1` shift files, original photo verification and ordinary development exports keep working.

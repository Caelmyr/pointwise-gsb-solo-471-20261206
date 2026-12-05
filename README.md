# Cross Plate

Serve the directory over HTTP and open `index.html`. Fit the single or mixed demonstration sample and select a second phase. Advance the first front four times. Dry the plate and turn it to run the second front. The raster remains in the plate's coordinates throughout development. Forecasting displays both possible samples and leaves the mounted plate in place.

The dye PNG is 16 × 16. A dye spot at plate `(x, y)` maps to column `1+x`, row `14−y`. Red is 19 times the mass at that spot. The separate front PNG places front x on row 2, front y on row 4, and marks drying and rotation at `(2, 7)` and `(3, 7)`. Both front columns use `1+distance`. Exports include the full development CSV, physical state JSON and a replayable shift archive. The compare input reads native PNGs, treating transparent pixels as missing.

Run `node --test` to check the model and original formats.

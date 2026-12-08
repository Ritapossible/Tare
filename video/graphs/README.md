# Graph Sharding demo video

`tare-graph-sharding.mp4` (2:09, 1920x1080, not committed: `*.mp4` is gitignored) and its captions
`tare-graph-sharding.srt` are built from this folder:

| Step | Command | What it does |
|---|---|---|
| 1 | `node scripts/graph_check.mjs > video/graphs/graph_check.txt` (graph ids exported, no payment) | A live run of all three graphs; the terminal scene shows this exact output |
| 2 | `python3 video/voice.py <build> <kokoro model dir> af_heart 0.95 video/graphs/script.json` | Female voice-over, one WAV per line, with [Kokoro](https://github.com/thewh1teagle/kokoro-onnx) (open source, runs locally) |
| 3 | `npm run app`, then `node video/graphs/render.cjs <build> http://127.0.0.1:4020` | Renders every scene frame by frame from screenshots: slides, the owner's SERV console screenshots (`docs/screenshots/`), the live check output, the landing page and the real Base mainnet receipt |
| 4 | `node video/graphs/assemble.mjs <build> video/graphs/tare-graph-sharding.mp4` | Crossfades, the voice line by line, subtitles burned into a band under the picture; writes the `.srt` |

Every run id on screen is real (the 8 Dec 2026 `graph_check` run, and the receipt's runs from the first
mainnet buy); the settlement hash is the real Base transaction.

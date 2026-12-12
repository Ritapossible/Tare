# Graph Sharding demo video

`tare-graph-sharding.mp4` (2:11, 1920x1080; the build output here is gitignored, and the published copy is committed as `web/video/tare-graph-sharding.mp4`, served at tare-agent.vercel.app/video/tare-graph-sharding.mp4) and its captions
`tare-graph-sharding.srt` are built from this folder:

| Step | Command | What it does |
|---|---|---|
| 1 | `node scripts/graph_check.mjs > video/graphs/graph_check.txt` (graph ids exported, no payment) | A live run of all three graphs; the terminal scene shows this exact output |
| 2 | `python3 video/voice.py <build> <kokoro model dir> af_heart 0.95 video/graphs/script.json` | Female voice-over, one WAV per line, with [Kokoro](https://github.com/thewh1teagle/kokoro-onnx) (open source, runs locally) |
| 3 | `node video/graphs/render.cjs <build> https://tare-agent.vercel.app` | Renders every scene frame by frame from screenshots, each inside a desktop browser window (1600x900, page scenes at 1.5x scale with the real address bar): slides, the owner's SERV console screenshots (`docs/screenshots/`), the live check output, the landing page and the real Base mainnet receipt |
| 4 | `node video/graphs/assemble.mjs <build> video/graphs/tare-graph-sharding.mp4` | Puts the window on a white backdrop (`video/frame.html`, as in the first demo), switches each scene's title bar, crossfades, the voice line by line, dark subtitles under the window; writes the `.srt` |

Every run id on screen is real (the 8 Dec 2026 `graph_check` run, and the receipt's three graph runs from the
11 Dec 2026 Tokyo mainnet buy); the settlement hash is the real Base transaction.

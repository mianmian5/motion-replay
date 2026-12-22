# Motion Replay

Motion Replay is an offline browser player for reviewing vehicle movements. Pause a scene to see where each car was, how fast it was moving and when braking began. The camera views, overhead tracks and vehicle signals share one timeline.

## Collision demo

[![Animated preview of a synthetic rear-end collision in the tracking, chase and overhead views](demo/preview.gif)](https://github.com/mianmian5/motion-replay/raw/refs/heads/main/demo/rear-end.mp4)

**[Watch or download the 22-second demo (MP4)](https://github.com/mianmian5/motion-replay/raw/refs/heads/main/demo/rear-end.mp4)**

The video pauses one frame before contact and again at 4.100 s. Watch the speed readings and brake signals, then compare the second run. Car A brakes 0.7 seconds earlier and stops 4.2 metres behind Car B.

Both runs use the built-in synthetic examples. The player works offline without the files in the `demo/` folder.

## Quick start

If you downloaded the ZIP, extract the whole folder first. Open [index.html](index.html) in Chrome or Edge. No installation, server or internet connection is required.

1. Press **Play** to watch the **Late braking** example. Car A (teal) follows Car B (amber).
2. Under **Key events**, select **First contact** to pause at 4.100 s. Press the left arrow to inspect the last sample before impact.
3. In **Vehicle signals**, select **Brake**. Click **Car A starts braking** to see the gap between the cars when Car A first applies the brakes.
4. Choose **Early braking** from the **Example** menu and press **Play**. Car A brakes 0.7 seconds earlier and stops 4.2 metres behind Car B.

## Built-in examples

The browser generates all four examples in memory using [examples.js](examples.js). Both camera views and the map use the same synthetic trajectories. The examples illustrate timing and vehicle motion. They use rigid car models and do not simulate body damage.

| Example | What to look for |
| --- | --- |
| Late braking | Both cars start at 64.8 km/h with 16.8 m between bumpers. Car B brakes at 1.400 s and Car A at 2.800 s. First contact occurs at 4.100 s. The subsequent motion uses a simple equal-mass impact model. |
| Early braking | The starting conditions are unchanged. Car A brakes at 2.100 s, 0.700 s earlier. Both stop with 4.2 m to spare. |
| Cross traffic | Two perpendicular paths meet at an intersection. Playback ends at first contact at 4.000 s. |
| Lane change | Car B moves into Car A’s lane. Car A slows down. At 3.250 s the minimum bumper gap is 1.25 m. |

## Controls

- **Multi-view** links the tracking camera, chase camera, overhead map, vehicle readouts and signal plot. Click the smaller camera to switch between the tracking and chase views. Drag the main view to orbit and scroll to zoom.
- **3D** expands the main camera. Choose the driver’s view, overhead view or automatic camera. WebGL 2 is required for the camera views. The map, plots and recorded video remain available without it.
- **Tracks** expands the overhead map. Choose a fixed frame or follow the vehicles. Drag to pan and scroll to zoom.
- **Key events** jumps to a marked time. Click the plot or drag the timeline to seek. Select speed, brake input or acceleration. Teal identifies Car A and amber identifies Car B.
- **Play** or Space starts or pauses playback. Left and right step through trajectory samples. Synthetic samples are 25 ms apart. **Restart** returns to zero. Playback rates range from 0.25× to 4×.

## Local files

Select **Open files** and choose one UTF-8 JSON track file, up to six browser-compatible videos, or both in the same selection. Supported file extensions are MP4, M4V, WebM and MOV. Encoding support varies by browser. Cameras start at the same time and play muted. Click a video to expand it and click again to return. **Close files** returns to the most recent example.

All files are read locally. No uploads or browser storage are used. Selecting a new example releases the previous recording. Only the synthetic preview and demonstration video are included. No imported recordings, track files or credentials are bundled.

### Track format

The root object contains a required `frames` array and an optional `events` array. The JSON file limit is 64 MB. The trajectory determines replay length. Shorter videos hold their last frame. With videos alone, the longest video sets the duration.

| Field | Meaning |
| --- | --- |
| `frames[].t` | Time in seconds, beginning at 0 and increasing strictly. Use 2 to 150,000 samples. |
| `frames[].actors` | 1 to 12 vehicles. All frames must use the same set of IDs. The first car is the camera target. |
| `actors[].id` | Unique text label of up to 48 characters. |
| `actors[].x`, `actors[].y` | Vehicle centre in local planar metres. |
| `actors[].yaw` | Heading in radians, counterclockwise from the positive X axis. |
| `actors[].speed_mps` | Nonnegative speed in metres per second. The display converts to km/h. |
| `actors[].accel_mps2` | Optional longitudinal acceleration in metres per second squared. |
| `actors[].brake` | Optional brake input between 0 and 1. The first transition from zero to positive marks onset. An initial positive reading is labelled as a first observation. |
| `actors[].dimensions_m` | Optional array of length, width and height in metres. |
| `events[].t`, `events[].label` | Event time and short text label. Use `kind` equal to `contact` for a known impact. |

The player interpolates positions and headings between samples. Brake input holds its previous value until the next sample. Contact times must be supplied by the recording. The player does not infer collisions from video.

## Acknowledgements

The player supports playback of material made with BeamNG.tech. For that material, select **BeamNG.tech footage** or set the JSON root field `source` to `BeamNG.tech`. The text watermark and the following credit appear over the replay.

Content shown courtesy of BeamNG GmbH

The credit is a display overlay. It does not modify original files. The built-in synthetic examples are generated independently and carry their own label.

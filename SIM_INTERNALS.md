# MakeCode & WoM Simulator Runtime Internals

Because `pxt-microbit-wom-tester` is a standalone repository that **must not modify** `pxt-microbit-wom-sim`, this document records the exact runtime globals, private field contracts, and traps in the bundled MakeCode editor and simulator (`simulator.html`).

---

## 1. MakeCode Editor Iframe (`editorWin`)

Mount the target URL (with a cache-busting query param before `#`, e.g., `?_run=<ts>#project:...`) in a **visible** `<iframe>` with non-zero dimensions. Never apply `display: none` or `0×0` sizing—Chromium throttles `requestAnimationFrame` (breaking servo rotation, joystick spring-back, PIR decay, and color-ball physics) and returns zeroed `getBoundingClientRect()` coordinates.

### 1.1 Extracting Project Sources & Cleaning Up IndexedDB
- **`window.pxt.workspace` is NOT exposed globally** in the bundled MakeCode web app. Do not poll or call `editorWin.pxt.workspace`.
- **IndexedDB storage:** MakeCode stores projects in same-origin IndexedDB database `__pxt_idb_workspace_microbit_v9` (dynamically named `__pxt_idb_workspace_${pxt.storage.storageId()}_${prefix}`, where `prefix` comes from `pxt.appTarget.appTheme.browserDbPrefixes[major]`).
  - Object store `"headers"`: project metadata records (`{ id, name, modificationTime, recentUse, isDeleted, ... }`).
  - Object store `"texts"`: project file maps (`{ id, files: { "main.ts": string, "main.blocks": string, "pxt.json": string, ... } }`).
- **Fast-path for `#project:<base64>`:** Can also be decoded directly via `editorWin.pxt.lzmaDecompressAsync` (after `atob` → `Uint8Array`), whereas `#pub:<id>`, `#import:<id>`, and `?import=<url>` are fetched asynchronously by MakeCode from `https://www.makecode.com/api/` and written into IndexedDB.
- **Safe cleanup rule (mandatory):** On `pavel98volk.github.io`, both apps share the user's real `My Projects` IndexedDB. **Snapshot all existing IDs in `"headers"` before mounting `#editor-frame`**, identify the newly added header ID once imported, and after the test run delete **only** header/text IDs that were not in the pre-run snapshot.

### 1.2 Blockly XML (`main.blocks`) Conventions
- Top-level `on start` container block: `type="pxt-on-start"`.
- Top-level `forever` loop block: `type="device_forever"` (not `basic_forever`).
- Variable blocks: `type="variables_set"` and `type="variables_change"` (variable name in `<field name="VAR">`).
- Ignore blocks with `disabled="true"` and top-level floating blocks that are not hat/event roots when checking reachable execution paths.

### 1.3 Simulator Boot, View Switching & Reset (`sim.reset()`)
- Nested simulator iframe: `editorWin.document.querySelector<HTMLIFrameElement>('iframe[src*="simulator.html"]')`.
- **Sandbox / narrow-viewport view switching:** When MakeCode boots embedded in an `<iframe>` (`pxt.shell.isSandboxMode()`), `#root` starts in `miniSim sandbox` mode with `simulator.html` collapsed (`0×0`) until the top-bar `.sim-menuitem` ("Show Simulator") is clicked (adding `.simView` to `#root` via `openSimView()`). **Trap:** clicking `.sim-menuitem` a second time after `.simView` / `.active` is set calls `startStopSimulator()` and stops the simulator—always guard against clicking it when already active. (In non-sandbox narrow mode, click `#miniSimOverlay` to enter `fullscreensim`, or `#computertogglesim` / `.expand-button` with `"Show"` in `title`.)
- Ready condition: `simulator.html` has visible non-zero dimensions (`width >= 180 && height >= 150`), `simWin.pxsim?.runtime?.running === true`, `simWin.pxsim?.board()`, and `simWin.pxsim?.visuals?.WomModuleManager?.getActive()`.
- **Clean restart (`sim.reset()`):** Trigger `editorWin.postMessage({ type: "simulator", command: "restart" }, "*")` (or click `.sim-toolbar .restart-button` in `editorWin.document`), then wait until `simWin.pxsim.board()` is a **new** `DalBoard` instance with `runtime.running === true`, re-attach runtime spies, and wait `startupWaitMs`.

---

## 2. Built-in micro:bit State (`DalBoard`)

Access via `const b = simWin.pxsim.board()`.

### 2.1 5×5 LED Matrix (`b.ledMatrixState`)
- Screen enabled: `b.ledMatrixState.disabled !== true` (`disabled` is `undefined` until `led.enable(...)` is called).
- Pixel buffer: `b.ledMatrixState.image.data` (row-major `data[y * b.ledMatrixState.image.width + x]`, brightness `0..255`, or `b.ledMatrixState.image.get(x, y)` for `x, y` in `0..4`).

### 2.2 Sound & Audio (`sim.sound`) — Critical `pxsim` Trap
- **DO NOT rely on `pxsim.music.isSoundPlaying()` or `pxsim.AudioContextManager.frequency()` directly:**
  - In `pxtsim.js`, `AudioContextManager.isAudioElementActive()` returns `!!AudioToneSource.instance`. When a tone ends (`AudioContextManager.stop()`), PXT sets gain to `0` **without** disposing `AudioToneSource.instance` or clearing `.frequency`. After the very first tone finishes, `isSoundPlaying()` stays `true` forever and `frequency()` returns the stale Hz forever.
- **Required runtime spy on `simWin.pxsim.AudioContextManager`:**
  - Wrap `tone(freq, gain)`: mark tone active when `freq > 0 && gain > 0`, store `currentFreq = freq`, and increment `eventsCount`.
  - Wrap `setCurrentToneGain(gain)`: if `gain <= 0`, mark tone inactive and `currentFreq = 0`.
  - Wrap `stop()`, `stopAll()`, and `muteAllChannels()`: mark tone inactive and `currentFreq = 0`.
  - Wrap `playInstructionsAsync(instructions, ...)` (used by modern `music.play` melody/playable blocks): mark instruction playback active until its returned `Promise` settles, and increment `eventsCount`.
  - Combine with V2 sound expressions (`!!simWin.pxsim.codal?.music?.isSoundExpPlaying?.()`; also spy `pxsim.music.__playSoundExpression` to count transient starts) and recorded audio (`!!simWin.pxsim.record?.audioIsPlaying?.()`).
- Built-in V2 speaker state: `Boolean(b.speakerEnabled)` (defaults to `true`).

### 2.3 Built-in Inputs (`sim.microbit`)
- **Buttons A / B / AB (`b.buttonPairState`):**
  - Instances: `aBtn` (`id = 1`), `bBtn` (`id = 2`), `abBtn` (`id = 3`). Events: `DOWN = 1`, `UP = 2`, `CLICK = 3`.
  - `press()`: For `"A"` / `"B"`, set `btn.pressed = true` and `b.bus.queue(btn.id, 1)`. For `"AB"`, set `b.usesButtonAB = true; aBtn.pressed = bBtn.pressed = abBtn.pressed = true;` and `b.bus.queue(3, 1)`.
  - `release()`: Set `pressed = false` (all three for `"AB"`) and queue **both** `UP` (`2`) and `CLICK` (`3`) on `b.bus` (`b.bus.queue(id, 2); b.bus.queue(id, 3)`) so `input.onButtonPressed` handlers fire.
- **V2 Touch Logo (`b.logoTouch`):**
  - `id = 121` (`DAL.MICROBIT_ID_LOGO`). Call `b.ensureHardwareVersion(2)`.
  - `press()`: `b.logoTouch.pressed = true; b.bus.queue(121, 1);` (`Pressed`).
  - `release()`: `b.logoTouch.pressed = false; b.bus.queue(121, 2); b.bus.queue(121, 3);` (`Released` + `Touched`).
- **Accelerometer & Gestures (`b.accelerometerState.accelerometer`):**
  - Bus ID: `DAL.MICROBIT_ID_GESTURE = 13`.
  - Gesture codes: `logoUp` = `1`, `logoDown` = `2`, `tiltLeft` = `3`, `tiltRight` = `4`, `screenUp` = `5`, `screenDown` = `6`, `freeFall` = `7`, `3g` = `8`, `6g` = `9`, `8g` = `10`, `shake` = `11`.
  - Trigger gesture: `acc.activate(); acc.forceGesture(code);` (updates `lastGesture` for `input.isGesture` and queues on `b.bus` for `input.onGesture`).
  - **Cartesian X/Y sign inversion trap:** `input.acceleration(Dimension.X)` and `Dimension.Y` read `SIMPLE_CARTESIAN`, which returns **`-sample.x`** and **`-sample.y`**, while `Dimension.Z` returns **`+sample.z`**. Therefore `setAccelerometer(x, y, z)` must call `acc.activate(); acc.update(-x, -y, z)`.
- **Other On-Board Sensors:**
  - Temperature: `b.thermometerState.usesTemperature = true; b.thermometerState.temperature = celsius;`
  - Light level (`0..255`): `b.lightSensorState.usesLightLevel = true; b.lightSensorState.lightLevel = level;`
  - Sound level (`0..255`, V2 mic): `b.ensureHardwareVersion(2); b.microphoneState.setUsed(); b.microphoneState.setLevel(level);` (also triggers `onSound` threshold events on `b.bus`).
  - Compass (`0..359`): `b.compassState.usesHeading = true; b.compassState.heading = deg;`

### 2.4 Raw Edge Connector Pins (`b.edgeConnectorState`)
- Pin lookup: `P0..P16` → `id = 100 + n`, `P19` → `119`, `P20` → `120` (`b.edgeConnectorState.getPin(id)` or `b.edgeConnectorState.pins[n]`).
- `digitalRead`: if `(pin as any).womDigitalValue !== undefined && (pin as any).womDigitalValue >= 0`, return `(pin as any).womDigitalValue`; else `pin.value > 100 ? 1 : 0`.
- `analogRead`: `(pin as any).womAnalogValue !== undefined ? (pin as any).womAnalogValue : (pin.value || 0)`.
- `servoPulse`: `(pin as any).womServoPulse ?? null`.

---

## 3. World of Modules (`WomModuleManager` & Module Internals)

Access via `const mgr = simWin.pxsim.visuals.WomModuleManager.getActive()`.

### 3.1 Module Registry & Spawn Ordering
- Spawned modules live in `(mgr as any).modulesByPinKey: Record<string, IWomModule>`, keyed by canonical sorted pins (`"P0,P1"`, `"P1"`, `"P12,P13,P14"`, `"P19,P20"`).
- Because keys are non-integer strings, `Object.values((mgr as any).modulesByPinKey)` preserves **exact chronological spawn order** (`1`-based index `1` = first spawned matching module, `2` = second, etc.).
- Public `IWomModule` properties: `moduleType: string`, `displayName: string`, `pinKey: string`, `pins: string[]`, `element: SVGGElement`.
- **Input-driving rule:** `b.updateSubscribers` calls `mgr.updateAllModules()` → `mod.updateState()` on every display/pin update. Never mutate `pin.womDigitalValue` / `pin.womAnalogValue` directly for a WoM module—always update the module instance's own state/methods below so `updateState()` does not overwrite your input.

### 3.2 Per-Module Private Field & Method Reference

*(All private TypeScript members below compile to standard JS properties/methods on the runtime instance; access via `(mod as any)`.)*

| `moduleType` | Class | Runtime Fields & Adapter Instructions |
| :--- | :--- | :--- |
| `"rgb"` | `WomRgbModule` | Fixed `pins: ["P12", "P13", "P14"]`. **No RGB fields stored on module.** Read `pin.value` (`0..1023`) from **`P13` = Red**, **`P14` = Green**, **`P12` = Blue**, converting each channel via `Math.round((clamp(pin.value, 0, 1023) / 1023) * 255)`. |
| `"tm1650"` | `WomTm1650Module` | Fixed `pins: ["P19", "P20"]`. Fields: `digitMasks: number[4]` (I2C `0x34..0x37`; bits `0..6` = segments A–G, bit `7` `0x80` = dot), `displayOn: boolean` (defaults to `true`), `intensity: number` (`1..8`, default `3`).<br>**Trap:** `libs/tm1650/tm1650.ts` auto-calls `on()` inside `dat()` and `showSring()`, emitting I2C `0x24` (`0x31`) automatically on first write. Explicit `TM1650.on()` **cannot** be checked via an I2C `0x24` spy—only via static analysis (`code.isCalledBefore` / `code.hasCall`). |
| `"servo"` | `WomServoModule` | Single signal pin (`["P1"]`, `["P4"]`, `["P2"]`, or `["P10"]`). Fields: `mode: "360" \| "270" \| "continuous"`, `currentAngle: number` (animates toward `targetAngle` at `720°/s`), `targetAngle: number`, `targetRpm: number` (`> 0` CW, `< 0` CCW, `0` stopped). Raw pulse on `(pin as any).womServoPulse` (`500..2500` µs).<br>**Note:** Positional servos spawned without `servo_init` start `currentAngle` at a **random** angle before animating to `targetAngle`. |
| `"joystick"` | `WomJoystickModule` | `pins: [pinX, pinY]`. Fields: `xVal` (`0..1023`, center `512`), `yVal` (`0..1023`, center `512`), `maxRadius = 12`. Methods: `stopSpring()`, `applyOffset(dx, dy, overrideXVal?, overrideYVal?)`, `getDirectionLabel()` (`"Left"` `x<100`, `"Right"` `x>700`, `"Down"` `y<100`, `"Up"` `y>700`, else `"Center"`).<br>**Driving:** Always call `mod.stopSpring()` first, then:<br>• `"up"` → `mod.applyOffset(0, -12, 512, 1023)`<br>• `"down"` → `mod.applyOffset(0, 12, 512, 0)`<br>• `"left"` → `mod.applyOffset(-12, 0, 0, 512)`<br>• `"right"` → `mod.applyOffset(12, 0, 1023, 512)`<br>• `"center"` / `release()` → `mod.applyOffset(0, 0, 512, 512)` (settles immediately without multi-frame spring lag). |
| `"button"` | `WomButtonModule` | Active-low on `pins[0]` (`0` = pressed, `1` = released). Drive via `mod.isMousePressed = pressed; mod.refreshPressedState();`. |
| `"color"` | `WomColorModule` | Fixed `pins: ["P19", "P20"]` (I2C `0x53`). Fields: `balls` (`{ id: "red"\|"green"\|"blue"\|"yellow", homeX, x, y, vy, isDragging, group, circle }[]`), `sensorCenterX = 74`, `sensorCenterY = 72`, `floorY = 123`, `currentR`, `currentG`, `currentB`.<br>• `show(color)`: Park all other balls at `(b.homeX, 123)` with `isDragging = false; vy = 0`, then call `mod.bringBallToCenter(ball)` (snaps to `(74, 72)` with `0` noise: pure `[255,0,0]`, `[0,255,0]`, `[0,0,255]`, or `[255,255,0]`).<br>• `clear()` / `show("none")`: Park all 4 balls at `(b.homeX, 123)`, `isDragging = false; vy = 0`, update SVG `transform`s, and call `mod.sampleRgb(true)` (ambient grey `~100..110`).<br>• `showRgb(r, g, b)`: `onI2cWrite` calls `this.sampleRgb(true)` whenever `REG_R` (`0x10`) is selected, overwriting `currentR/G/B`. To support `showRgb`, wrap `mod.sampleRgb` on the instance while a custom RGB override is active (clearing the override on `show()` / `clear()`). |
| `"ir"` | `WomIrModule` | Active-low on `pins[0]` (`0` = obstacle, `1` = clear). Drive via `mod.isHovering = detected; mod.refreshDetectionState();`. |
| `"pir"` | `WomPirModule` | Active-high on `pins[0]` (`1` = motion when `internalEnergy >= 150`, decays at `500/s`).<br>• `triggerMotion()`: set `mod.internalEnergy = 1023; mod.updateMotionVisuals(); mod.ensureDecayLoop();` (or call `mod.rotateHandAroundCenter(0.8)`).<br>• `waveHand(ms)`: call `mod.rotateHandAroundCenter(...)` periodically over `ms`.<br>• `setMotion(false)`: cancel `mod.decayAnimId` if non-null (`mod.decayAnimId = null`), set `mod.internalEnergy = 0; mod.updateMotionVisuals();`. |
| `"potentiometer"` | `WomPotentiometerModule` | Analog `0..1023` on `pins[0]`. Call `mod.setValue(val)`; read `mod.currentValue`. |
| `"light"` | `WomLightModule` | Analog `0..1023` on `pins[0]` (`womAnalogValue` stores `1024 - lightLevel`). **Must** call `mod.setLightLevel(val)`; read `mod.lightLevel`. |
| `"ultrasonic"` | `WomUltrasonicModule` | `pins: [trigPin, echoPin]`. Call `mod.setDistance(cm)` (`0..300`, sets `womPulseMicros = cm * 58` on `echoPin`); read `mod.distanceCm`. |
| `"dht11"` | `WomDht11Module` | `pins[0]` stores sentinel `-(requestedValue + 1000)` based on `lastQueryType` (`0`=°C, `1`=°F, `2`=%RH). Fields: `tempC` (`0..50`, default `25`), `humidity` (`0..100`, default `60`).<br>**Coupling trap:** `mod.setTemperature(c)` runs `updateHumidityFromPhysics()` (Magnus formula), mutating `mod.humidity`! In the tester's `setTemperature(c)` adapter, save `const prevHum = mod.humidity` before `mod.setTemperature(c)` and call `mod.setHumidity(prevHum)` immediately after so `setTemperature` and `setHumidity` act independently in tests. |

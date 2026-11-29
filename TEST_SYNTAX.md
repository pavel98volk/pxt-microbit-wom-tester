# Test File Syntax & API Reference (`*.womts`)

Tests for `pxt-microbit-wom-tester` use the **`.womts`** (*WoM Test Suite*) file extension and are written as **plain JavaScript**. Built-in suites live in `./tests/*.womts` (selectable directly from the web app's dropdown), and users can also upload any local `*.womts` file.

Using JavaScript inside `.womts` files gives test authors full access to variables, loops, conditionals, helper functions, and `Math.*` computations without learning a bespoke scripting language, while providing a concise, domain-specific testing API for MakeCode micro:bit and World of Modules (WoM).

---

## 1. File Structure & Globals

A `.womts` file is a plain text JavaScript script executed by the tester runner. The runner injects the following top-level functions and helpers into the test file's scope:

| Symbol | Purpose |
| :--- | :--- |
| `suite(options)` | Optional suite-level configuration (title, default timeouts, polling intervals). |
| `analysis(name, fn)` | Defines a **Program Analysis** (static code/block structure) test. |
| `test(name, [options], fn)` | Defines an async **Simulator** test (actions, waits, and state assertions). |
| `wait(ms)` | Asynchronous delay helper (also has `wait.until(...)`). |
| `expect(actual)` | Fluent assertion helper where every matcher accepts an optional trailing `failMsg`. |
| `assert(condition, failMsg)` | Simple boolean assertion helper. |
| `log(message)` | Writes a diagnostic note to the test step log. |

### Minimal Example (`traffic_light.womts`)

```js
suite({
  title: "Traffic Light & Rocker Lab",
  defaultTimeoutMs: 5000,
  resetBeforeEach: false,
});

analysis("Variables are initialized before change-by", ({ code, expect }) => {
  expect(code.findChangeBeforeSet()).toEqual([], "Every variable must be initialized with 'set' before 'change by'");
});

test("Pressing A and moving 1st rocker up lights 1st RGB red", async ({ sim, expect, wait }) => {
  await wait(300);

  await sim.microbit.button("A").click();
  sim.module("rocker", 1).move("up");
  await wait(250);

  expect(sim.hasModule("rgb", 1)).toBe(true, "We must immediately use RGB module after clicking A");
  const rgb = sim.module("rgb", 1);
  expect(rgb.isColor("red")).toBe(true, "Expected 1st RGB LED to turn red when rocker is pushed up");
  expect(rgb.rgb()).toEqual({ r: 255, g: 0, b: 0 }, "RGB output should be pure red (255, 0, 0)");

  sim.module("rocker", 1).release();
});
```

---

## 2. Suite & Test Configuration

### `suite(options)`
Optional metadata block placed at the top of the file:

```js
suite({
  title: "Lesson 5 Auto-Grader",
  defaultTimeoutMs: 10000,   // Max time per test() before timeout failure
  startupWaitMs: 400,        // Automatic settle wait after simulator boots
  resetBeforeEach: true,     // Restart the micro:bit runtime before each test()
});
```

### `analysis(name, [options], ({ code, expect, assert, log }) => { ... })`
Defines a static program analysis check. Optional `options` accepts `tags` (`string[]`).

### `test(name, [options], async ({ sim, code, expect, wait, log }) => { ... })`
Per-test options override suite defaults:

```js
test("Fresh start check", { reset: true, timeoutMs: 8000, tags: ["Task 1"] }, async ({ sim, expect, wait }) => {
  // ...
});
```

- `reset` (`boolean`): If `true`, restarts the simulator program cleanly before running this test. You can also call `await sim.reset()` manually mid-test.
- `timeoutMs` (`number`): Per-test execution timeout in milliseconds.
- `tags` (`string[]`): Optional labels (e.g., `["Task 1"]`) displayed in the report UI and text/JSON exports.

---

## 3. Waiting & Polling (`wait`)

### Fixed Delay
```js
await wait(500); // Wait 500 ms while the simulator continues running
```

### Wait Until Condition
Polls a synchronous predicate until it returns a truthy value or throws a timeout error:

```js
await wait.until(
  () => sim.hasModule("rgb", 1) && sim.module("rgb", 1).isColor("green"),
  {
    timeoutMs: 3000,   // default: 2000
    intervalMs: 50,    // default: 50
    message: "Expected 1st RGB module to turn green within 3s",
  }
);
```

### Wait for Module to Spawn
Because WoM modules spawn lazily when the student's code first executes a block targeting that module, `sim.waitForModule(...)` waits until a module appears:

```js
const disp = await sim.waitForModule("tm1650", 1, { timeoutMs: 2000 });
```

---

## 4. Program Analysis API (`code`)

Available inside both `analysis(({ code, expect }) => ...)` and `test(async ({ code }) => ...)`. Operates on the project's `main.ts`, `main.blocks` (XML), and `pxt.json`.

### Raw Project Sources
- `code.mainTs` (`string`): Generated TypeScript source of the project.
- `code.blocksXml` (`string`): Raw Blockly XML of `main.blocks`.
- `code.blocksDoc` (`XMLDocument`): Parsed XML DOM (`DOMParser`) for custom XPath / `querySelectorAll` queries.
- `code.pxtJson` (`object`): Parsed `pxt.json` manifest (dependencies, files, etc.).

### Built-in Analysis Helpers

#### 1. Variable Initialization Order (`change by` before `set`)
```js
// Returns array of violations: [{ variable: "score", blockId: "...", location: "on start" }, ...]
const issues = code.findChangeBeforeSet();
expect(issues).toEqual([]);

// Or check a specific variable:
expect(code.isVariableSetBeforeChange("counter")).toBe(true);
```
Checks Blockly XML (`variables_change` vs `variables_set`) and TypeScript AST (`+=` vs `=`) across top-level (`on start`) execution paths and event handlers (`forever`, `input.onButtonPressed`, etc.). A variable that is `set` in `on start` counts as initialized for all subsequent event handlers.

#### 2. Call Ordering (e.g., `TM1650.on()` before showing data)
```js
// Verify TM1650.on() is called before any display write in on-start / reachable paths
expect(
  code.isCalledBefore("TM1650.on", [
    "TM1650.showNumber",
    "TM1650.showSring", // Note: upstream YahBoom API spelling is `showSring`
    "TM1650.digit",
    "TM1650.showHex",
    "TM1650.showRunging",
    "TM1650.showDpAt",
  ])
).toBe(true);
```

#### 3. Block, Call, and Dependency Queries
```js
code.usesBlock("variables_set");                 // boolean — checks main.blocks
code.countBlocks("device_forever");              // number
code.hasCall("TM1650.on");                       // boolean — checks main.ts AST
code.findCalls("ModuleWorld_PWM.RGB");           // array of call AST nodes with args & scope
code.getVariables();                             // string[] — declared variable names
code.hasExtension("tm1650");                     // boolean — checks pxt.json dependencies
```

---

## 5. Module Selection & Existence Checks (`sim`)

All numeric indices are **1-based** (`1` = first spawned module of that type, `2` = second, etc.), matching natural test descriptions like *"second RGB module"* or *"first rocker module"*.

### Supported Module Types & Aliases

| Canonical `type` | Accepted Aliases | Category | Notes |
| :--- | :--- | :--- | :--- |
| `"rgb"` | `"rgbLed"` | Output | WoM RGB LED module (`P12`/`P13`/`P14`) |
| `"tm1650"` | `"segment"`, `"display"` | Output | 4-digit 7-segment I2C display (`P19`/`P20`) |
| `"servo"` | `"servo:360"`, `"servo:270"`, `"servo:continuous"` | Output | Supports servo sub-type filtering (see below) |
| `"joystick"` | `"rocker"` | Input | 2-axis analog rocker / joystick |
| `"button"` | `"womButton"` | Input | External WoM push button (not micro:bit A/B) |
| `"color"` | `"colorSensor"`, `"colorRecognition"` | Input | I2C color recognition module (`0x53`) |
| `"ir"` | `"obstacle"` | Input | Infrared obstacle sensor |
| `"pir"` | `"motion"` | Input | Passive infrared human motion sensor |
| `"potentiometer"` | `"pot"` | Input | Rotary analog potentiometer (`0..1023`) |
| `"light"` | `"photoresistor"` | Input | Analog photoresistor light sensor (`0..1023`) |
| `"ultrasonic"` | `"distance"` | Input | Ultrasonic distance sensor (`0..300 cm`) |
| `"dht11"` | `"tempHumidity"` | Input | Digital temperature & humidity sensor |

### Selecting Modules

```js
// 1. By type and 1-based index (index defaults to 1)
const firstRocker = sim.module("rocker");          // same as sim.module("rocker", 1)
const secondRgb   = sim.module("rgb", 2);          // 2nd RGB module
const secondBtn   = sim.module("button", 2);       // 2nd external button module

// 2. Selecting servos by servo type ("360" | "270" | "continuous")
const anyServo      = sim.module("servo", 1);                // 1st servo of any type
const servo270      = sim.module("servo:270", 1);            // 1st 270-degree servo
const servo360      = sim.module("servo:360", 2);            // 2nd 360-degree positional servo
const contServo     = sim.module("servo:continuous", 1);     // 1st continuous-rotation servo

// 3. Using an explicit filter object (supports servoType, pin, and 1-based index)
const p1Servo = sim.module("servo", { servoType: "270", pin: "P1" });
const secondCont = sim.module("servo", { servoType: "continuous", index: 2 });

// 4. Listing all matching modules (returns a standard JS Array of module handles)
const allServos = sim.modules("servo");
const all270Servos = sim.modules("servo:270");
```

> **Behavior when not found:** `sim.module(...)` throws a descriptive assertion error if no matching module has been spawned (e.g., `Module "rgb" #2 not found (spawned: 1)`). Use `sim.hasModule(...)` or `sim.tryModule(...)` (returns `null`) when existence itself is being tested.

### Checking Module Existence & Count

```js
expect(sim.hasModule("rgb")).toBe(true);                  // At least 1 RGB module exists
expect(sim.hasModule("rgb", 2)).toBe(false);              // 2nd RGB module does NOT exist
expect(sim.hasModule("servo:continuous")).toBe(true);     // At least 1 continuous servo exists
expect(sim.hasModule("servo", { servoType: "270", index: 2 })).toBe(true);

expect(sim.countModules("button")).toBe(2);               // Exactly 2 external buttons spawned
expect(sim.countModules("servo:360")).toBeGreaterThan(0);

// List all currently spawned module descriptors (useful for debugging or strict hardware checks)
// Returns: [{ type: "rgb", index: 1, pins: ["P12","P13","P14"], servoType?: "270" }, ...]
const spawned = sim.listModules();
```

---

## 6. Checking Simulator State

### 6.1 Internal micro:bit 5×5 LED Matrix (`sim.led`)

Coordinates follow standard micro:bit conventions: `x` in `0..4` (left → right), `y` in `0..4` (top → bottom).

```js
// Single pixel checks
sim.led.isLit(2, 2);             // boolean (true if brightness > 0 and screen enabled)
sim.led.brightness(2, 2);        // number 0..255

// Aggregate checks
sim.led.isEnabled();             // boolean (false if led.enable(false) was called)
sim.led.litCount();              // number 0..25
sim.led.isAllOff();              // boolean
sim.led.grid();                  // number[5][5] matrix of brightnesses (row-major: grid[y][x])

// Pattern matching (`#` = lit, `.` = off, `?` = ignore/wildcard)
expect(sim.led.matches(`
  . # . # .
  # # # # #
  # # # # #
  . # # # .
  . . # . .
`)).toBe(true);
```

### 6.2 Sound & Audio (`sim.sound`)

Detects tones (`music.playTone`, `music.ringTone`, `music.playMelody`, `pins.analogPitch`), V2 sound expressions (`music.playSoundEffect` / `happy`, `giggle`, etc.), and recorded audio playback.

```js
// Instantaneous checks
sim.sound.isPlaying();           // boolean — true if any audio/tone/sound expression is active right now
sim.sound.frequency();           // number — current oscillator frequency in Hz (0 when silent)
sim.sound.isSpeakerEnabled();    // boolean — micro:bit V2 built-in speaker state

// Polled check over the next X milliseconds (default interval: 100 ms)
// Checks whether sound was playing at least once during the next 1500 ms, sampling every 100 ms:
const heard = await sim.sound.playedDuring(1500, { intervalMs: 100 });
expect(heard).toBe(true);

// Detailed sampling over a time window (useful for math/duration/melody checks)
const stats = await sim.sound.sampleDuring(1000, { intervalMs: 100 });
// stats = {
//   anyPlaying: boolean,        // true if >= 1 sample was playing
//   allPlaying: boolean,        // true if every sample was playing
//   playingSamples: number,     // count of samples where sound was playing
//   totalSamples: number,       // e.g. 10 samples for 1000ms @ 100ms
//   frequencies: number[],      // sampled Hz values at each tick
//   eventsCount: number,        // total tone/sound starts observed by runtime hook
// }
expect(stats.playingSamples).toBeGreaterThanOrEqual(4);
```

### 6.3 RGB Diode Module (`sim.module("rgb", n)`)

Reads the module's simulated `R` (`P13`), `G` (`P14`), and `B` (`P12`) channels (`0..255`).

```js
const rgb = sim.module("rgb", 1);

// Exact / tolerant numeric RGB inspection
const { r, g, b } = rgb.rgb();             // { r: 255, g: 0, b: 0 }
expect(rgb.isRgb(255, 0, 0)).toBe(true);   // default tolerance: ±5 per channel
expect(rgb.isRgb(255, 128, 0, 15)).toBe(true); // custom tolerance ±15
expect(rgb.isOff()).toBe(false);

// Named text color inspection (case-insensitive)
rgb.colorName();                           // e.g. "red", "green", "blue", "yellow", "cyan", ...
expect(rgb.isColor("red")).toBe(true);
expect(rgb.isColor("Yellow")).toBe(false);
```

#### Named Color Classification Rules (`colorName()` / `isColor(name)`)

The built-in classifier converts `(r, g, b)` to HSV (`H` in `0..360°`, `S` in `0..1`, `V` in `0..1`) so both full-brightness and dimmed LEDs classify intuitively:

| Color Name | Aliases | Classification Rule |
| :--- | :--- | :--- |
| `"off"` | `"black"`, `"none"` | `r < 15 && g < 15 && b < 15` (`V < 0.06`) |
| `"white"` | — | `V >= 0.06 && S < 0.20` |
| `"red"` | — | `S >= 0.20` and (`H < 15` or `H >= 345`) |
| `"orange"` | — | `S >= 0.20` and `15 <= H < 45` |
| `"yellow"` | — | `S >= 0.20` and `45 <= H < 75` |
| `"green"` | — | `S >= 0.20` and `75 <= H < 155` |
| `"cyan"` | `"aqua"` | `S >= 0.20` and `155 <= H < 205` |
| `"blue"` | — | `S >= 0.20` and `205 <= H < 260` |
| `"purple"` | `"violet"` | `S >= 0.20` and `260 <= H < 290` |
| `"magenta"` | `"pink"` | `S >= 0.20` and `290 <= H < 345` |

### 6.4 TM1650 4-Digit 7-Segment Display (`sim.module("tm1650", n)`)

Decodes the 4 digit segment registers (`0x34..0x37`) and command register (`0x24`) into text, numbers, and raw masks.

```js
const seg = sim.module("tm1650", 1);

// Text & case-insensitive matching
seg.text();                                // e.g. "   1", "StOP", "12.5", "OFF" (trimmed via .text({ trim: true }))
expect(seg.shows(1)).toBe(true);           // Numeric or string argument; trims whitespace by default
expect(seg.shows("stop")).toBe(true);      // Case-insensitive by default! Matches "StOP", "STOP", "5t0P" -> see options
expect(seg.shows("Stop", { caseSensitive: true })).toBe(false);
expect(seg.shows("12.5")).toBe(true);      // Decimal points are preserved by default
expect(seg.shows("125", { ignoreDots: true })).toBe(true);

// Numeric parsing (for math comparisons)
const val = seg.number();                  // number | null (e.g. 42, -3.5, or null if non-numeric)
expect(val).toBeCloseTo(12.5, 0.01);

// Driver status
seg.isOn();                                // boolean (current displayOn bit)
seg.intensity();                           // number 1..8
seg.digits();                              // [{ char: "S", dot: false, mask: 0x6d }, ...] (length 4)
```

> **7-Segment Character Equivalence:** On a 7-segment display, some glyphs share identical segment patterns (e.g., `S` and `5` are both `0x6d`; `O` and `0` are both `0x3f`; `I` and `1` are both `0x06`; `b` is lowercase `0x7c`; `t` is `0x78`). By default, `.shows("Stop")` performs **7-segment-aware case-insensitive matching**, so `"5t0P"` / `"StOP"` / `"5tOP"` all match `"Stop"`. Pass `{ strictChars: true }` to require exact canonical character lookup.

### 6.5 Servo Module (`sim.module("servo", n)` / `sim.module("servo:270", n)`)

```js
const s = sim.module("servo:270", 1);

s.servoType();      // "360" | "270" | "continuous"
s.angle();          // number — current animated horn angle in degrees
s.targetAngle();    // number — last commanded positional target angle in degrees
s.rpm();            // number — signed RPM for continuous servo (+ CW, - CCW, 0 stopped)
s.direction();      // "cw" | "ccw" | "stopped"
s.pulse();          // number | null — raw PWM pulse width in microseconds (500..2500)
s.pins;             // string[] — e.g. ["P1"]
```

### 6.6 Raw Pins & Built-in State

```js
sim.pins.digitalRead("P0");      // 0 | 1
sim.pins.analogRead("P1");       // 0..1023
sim.pins.servoPulse("P2");       // microseconds | null
```

---

## 7. Influencing Modules (Emulating User Input)

### 7.1 micro:bit Built-in Inputs (`sim.microbit`)

```js
// Buttons: "A", "B", "AB"
sim.microbit.button("A").press();
await wait(150);
sim.microbit.button("A").release();

// Shorthand click (press -> wait holdMs -> release)
await sim.microbit.button("A").click();        // default holdMs = 100
await sim.microbit.button("B").click(250);
await sim.microbit.button("AB").click();

// V2 Touch Logo
await sim.microbit.logo.click();
sim.microbit.logo.press();
sim.microbit.logo.release();

// Sensors & gestures
sim.microbit.shake();
sim.microbit.gesture("tiltLeft");              // "shake" | "logoUp" | "logoDown" | "screenUp" | "screenDown" | "tiltLeft" | "tiltRight" | "freeFall"
sim.microbit.setAccelerometer(0, 0, -1023);    // x, y, z in milli-g
sim.microbit.setTemperature(28);               // °C (-5..50)
sim.microbit.setLightLevel(180);               // 0..255
sim.microbit.setSoundLevel(200);               // 0..255 (V2 microphone)
sim.microbit.setCompassHeading(90);            // 0..359 degrees
```

### 7.2 Rocker / Joystick (`sim.module("rocker", n)` / `"joystick"`)

```js
const rocker = sim.module("rocker", 1);

// Move and hold a cardinal direction: "up" | "down" | "left" | "right" | "center"
rocker.move("up");
await wait(200);
rocker.release();                              // springs/returns back to "center" (512, 512)

// Shorthand: hold a direction for N ms, then release
await rocker.hold("right", 300);

// Raw analog positioning (0..1023; X < 100 Left, X > 700 Right, Y < 100 Down, Y > 700 Up)
rocker.setXY(512, 1023);

// Inspect current input state
rocker.direction();                            // "Up" | "Down" | "Left" | "Right" | "Center"
rocker.xy();                                   // { x: 512, y: 1023 }
```

### 7.3 External Button Module (`sim.module("button", n)`)

```js
const btn2 = sim.module("button", 2);          // 2nd external WoM button

btn2.press();                                  // active-low pin = 0
await wait(150);
btn2.release();                                // pin = 1

await btn2.click();                            // press -> wait 100ms -> release
await btn2.click(400);                         // press -> wait 400ms -> release
```

### 7.4 Color Recognition Module (`sim.module("color", n)`)

Emulates dragging one of the simulator's colored circles (`"red"`, `"green"`, `"blue"`, `"yellow"`) directly to dead-center of the sensor (pure color, zero noise), removing it (`"none"` -> ambient grey), or supplying a custom RGB target.

```js
const colorSensor = sim.module("color", 1);

// Show a colored circle to the sensor (stays centered until removed or changed)
colorSensor.show("red");                       // "red" | "green" | "blue" | "yellow" | "none"
await wait(300);
colorSensor.clear();                           // alias for colorSensor.show("none")

// Shorthand: show circle for N ms, then remove it
await colorSensor.showFor("green", 400);

// Custom RGB override (0..255 each)
colorSensor.showRgb(255, 165, 0);
```

### 7.5 Other WoM Input Modules

```js
// IR Obstacle Sensor
sim.module("ir", 1).setObstacle(true);         // true = obstacle present (active-low 0), false = clear
await sim.module("ir", 1).triggerFor(300);     // obstacle present for 300ms, then clear

// PIR Motion Sensor
sim.module("pir", 1).triggerMotion();          // waves warm hand across sensor to cross threshold
await sim.module("pir", 1).waveHand(500);      // continuously orbits warm hand for 500ms
sim.module("pir", 1).setMotion(false);         // immediately clears motion energy to idle

// Potentiometer
sim.module("potentiometer", 1).setValue(768);  // 0..1023
sim.module("potentiometer", 1).setPercent(50); // 0..100 -> maps to 0..1023

// Photoresistor (Light Sensor)
sim.module("light", 1).setLevel(900);          // 0..1023 (higher = brighter)

// Ultrasonic Distance Sensor
sim.module("ultrasonic", 1).setDistance(15);   // 0..300 cm

// DHT11 Temperature & Humidity Sensor
sim.module("dht11", 1).setTemperature(32);     // 0..50 °C
sim.module("dht11", 1).setHumidity(80);        // 0..100 %
```

---

## 8. Assertions & Custom Failure Messages (`expect` & `assert`)

Every `expect(...)` matcher accepts an **optional trailing `failMsg` string** explaining *why* the check failed if it does not pass.

```js
// Standard matchers — all accept an optional trailing failMsg string:
expect(sim.hasModule("rgb", 1)).toBe(true, "We must immediately use RGB module after we clicked A");
expect(x).not.toBe(0, "Counter must not remain 0 after button click"); // `.not` works on all matchers
expect(obj).toEqual({ r: 255, g: 0, b: 0 }, "RGB diode must be pure red");
// Note: 2nd numeric arg to toBeCloseTo is an absolute ±tolerance delta (default 0.01):
expect(angle).toBeCloseTo(135, 2, "Servo angle should settle near 135° (±2°)");
expect(val).toBeCloseTo(12.5, "Display should show 12.5");

expect(n).toBeGreaterThan(10, "Value must exceed 10");
expect(n).toBeGreaterThanOrEqual(10, "Value must be at least 10");
expect(n).toBeLessThan(100, "Value must stay below 100");
expect(n).toBeLessThanOrEqual(100, "Value must not exceed 100");
expect(flag).toBeTruthy("Condition must be true");
expect(flag).toBeFalsy("Condition must be false");
expect(str).toContain("ok", "Output string must contain 'ok'");
expect(str).toMatch(/^\d+(\.\d+)?$/, "Display output must be numeric");

// Plain assertion helper
assert(r > g && r > b, `Expected red-dominant color, got (${r}, ${g}, ${b})`);
```

If `failMsg` is omitted, the runner generates a default diagnostic message (e.g., `Expected true, received false`). When `failMsg` is provided, the runner shows your message first followed by the expected/actual diff (e.g., `We must immediately use RGB module after we clicked A (expected true, got false)`).

---

## 9. Using Math, Loops & Custom Logic (Full Example: `smart_barrier.womts`)

Because every `.womts` file is standard JavaScript, math-driven assertions (proportional control, potentiometer-to-servo mapping, counter increments, color mixing, sound checks) are natural to write:

```js
suite({
  title: "Smart Barrier & Counter Assignment",
  defaultTimeoutMs: 8000,
});

// 1. Static Program Analysis
analysis("No variable is changed before set", ({ code, expect }) => {
  expect(code.findChangeBeforeSet()).toEqual([], "Initialize every variable with 'set' before using 'change by'");
});

analysis("TM1650 is turned on before showing numbers", ({ code, expect }) => {
  expect(code.isCalledBefore("TM1650.on", [
    "TM1650.showNumber",
    "TM1650.showSring",
    "TM1650.digit",
    "TM1650.showHex",
    "TM1650.showRunging",
    "TM1650.showDpAt",
  ])).toBe(true, "Call TM1650 'turn on' block before writing to the 7-segment display");
});

// 2. Dynamic Simulator Tests
test("Required hardware modules spawn on start", async ({ sim, expect, wait }) => {
  await wait(400);
  expect(sim.hasModule("tm1650", 1)).toBe(true, "TM1650 display must be initialized on start");
  expect(sim.hasModule("rgb", 1)).toBe(true, "RGB LED module must be initialized on start");
  expect(sim.hasModule("servo:270", 1)).toBe(true, "A 270° servo must be initialized on start");
  expect(sim.hasModule("color", 1)).toBe(true, "Color recognition sensor must be used on start");
});

test("Red circle triggers alarm sound, red RGB, and 'Stop' on display", async ({ sim, expect, wait }) => {
  const color = sim.module("color", 1);
  const rgb   = sim.module("rgb", 1);
  const seg   = sim.module("tm1650", 1);

  color.show("red");
  await wait(250);

  expect(rgb.isColor("red")).toBe(true, "1st RGB diode should turn red when red circle is shown");
  expect(seg.shows("Stop")).toBe(true, "TM1650 display should show 'Stop' (case-insensitive)");
  expect(sim.led.isLit(2, 2)).toBe(true, "Center pixel (2,2) on internal LED matrix should be lit");

  // Verify sound plays at least once over the next 1000ms (checked every 100ms)
  const alarmPlayed = await sim.sound.playedDuring(1000, { intervalMs: 100 });
  expect(alarmPlayed).toBe(true, "Alarm sound must play at least once within 1s of seeing red");

  color.clear();
});

test("Potentiometer maps linearly to 270° servo angle", async ({ sim, expect, wait }) => {
  const pot   = sim.module("potentiometer", 1);
  const servo = sim.module("servo:270", 1);

  for (const potVal of [0, 256, 512, 768, 1023]) {
    pot.setValue(potVal);
    await wait(500); // allow servo rotation animation to settle

    const expectedDeg = Math.round((potVal / 1023) * 270);
    expect(servo.angle()).toBeCloseTo(
      expectedDeg,
      8,
      `At potentiometer=${potVal}, expected 270° servo near ${expectedDeg}°`
    );
  }
});

test("Second external button increments TM1650 counter by 1 each click", async ({ sim, expect, wait }) => {
  const seg  = sim.module("tm1650", 1);
  const btn2 = sim.module("button", 2);

  const before = seg.number();
  expect(before).not.toBe(null, "TM1650 must display a numeric counter before pressing button #2");

  for (let i = 1; i <= 3; i++) {
    await btn2.click(120);
    await wait(150);
    expect(seg.number()).toBe(before + i, `After pressing 2nd button ${i} time(s), display should show ${before + i}`);
  }
});
```


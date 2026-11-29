# Склоочисники (Windshield Wipers)

Build a MakeCode micro:bit + World of Modules windshield wiper system across four incremental tasks.

## Task 1 — Basic Wiping
- Connect **two 360° positional servos** (e.g., `P1` and `P2`).
- Make both wipers sweep continuously back and forth between `0°` and `90°` without getting stuck in one position.

## Task 2 — Manual Controls (Buttons `A` and `B`)
- Pressing **Button `A`** starts wiping.
- Pressing **Button `B`** stops wiping and parks both wipers at **`90°`**.

## Task 3 — Automatic Rain Mode (Logo + `DHT11`)
- Pressing the **micro:bit Touch Logo** toggles between **Manual** mode and **Auto** mode.
- In **Auto** mode, read humidity from the **`DHT11`** sensor:
  - When humidity is **above `90%`**, the wipers sweep automatically.
  - When humidity is **`90%` or below**, the wipers stop and park at **`90°`**.
- Pressing the **Touch Logo** again returns to **Manual** mode (`A` starts, `B` stops).

## Task 4 — Speed Levels (`TM1650` + Rocker)
- Support **3 speed levels** (`0`, `1`, `2`), where higher speed produces faster wiping.
- Turn on the **`TM1650`** 7-segment display (`TM1650.on()`) and show the current speed number.
- Use a **rocker / joystick** module to adjust speed:
  - Moving the rocker **Up** increases the speed (clamped at `2`).
  - Pulling the rocker **Down** decreases the speed (clamped at `0`).
- Ensure every variable is initialized with `set` before using `change by`.

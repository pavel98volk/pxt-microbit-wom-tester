# Скарбничка (Piggy Bank)

Build a MakeCode micro:bit + World of Modules piggy bank across three incremental tasks.

## Task 2 — Coin Counter (`IR` + `TM1650`)
- Count coins that pass in front of the **IR obstacle sensor**.
- Turn on the **`TM1650`** 4-digit 7-segment display (`TM1650.on()`) before showing numbers or text on it.
- Display the coin counter on **`TM1650`**, starting at **`0`** when the program launches.
- Initialize every variable with `set` before using `change by`.
- Avoid pin conflicts:
  - Different module types must not share pins.
  - No two modules (same or different type) may use non-identical overlapping pin sets.
  - micro:bit LED matrix pins (`P3`, `P4`, `P6`, `P7`, `P9`, `P10`) cannot be used by external modules or servos unless `led.enable(false)` is called.

## Task 3 — Coin Release Servo (`90°` → `180°` → `90°`)
- Connect a **positional servo** initialized at **`90°`**.
- When **5 coins** are collected:
  1. Subtract `5` from the coin counter and show the updated count (`0`) on `TM1650`.
  2. Rotate the servo from **`90°`** to **`180°`** and hold for **2 seconds**.
  3. Return the servo back to **`90°`** after 2 seconds.

## Task 4 — Jam Protection (`> 500 ms`)
- If a coin or obstacle stays in front of the IR sensor for **more than `500 ms`**, do **not** count it (neither while held nor after it is removed).

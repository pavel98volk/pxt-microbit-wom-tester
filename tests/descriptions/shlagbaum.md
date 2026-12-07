# Shlagbaum

Build a MakeCode micro:bit + World of Modules shlagbaum with following


## Task 2 — Shlagbaum. Manual control
- Use 1 **360° positional servo** (e.g., `P1`) as a shlagbaum. Position '0' is treated as 'open' and 90 - as closed.
- When pressing the button A - we open shlagbaum. When pressing 'B' - close it.

## Task 2.1.1 — Automatic control
- Use a 'car detection' sensor (ultrasonic or IR) to detect the car and automatically open the shlagbaum
- Shlagbaum consistently stays fully open at least 200us after the car left the sensor detection range, then eventually closes.

## Task 2.1.2 — Logging function
- Create a custom function that takes servo position (0-360) as argument and does two things.
  1. Sets servo 360 position.
  2. Shows the parameter on tm1650.
- Replace all servo position setters in your program with the calls of this function.

## Task 2.1.3 — Joystick control (instead of 2.1.1)
- When pressing rocker pin upwards, we slowly move shlagbaum towards '0' position.
- When pressing rocker pin downward, we slowly move shlagbaum towards '90' position (by adding 1 each 100ms)

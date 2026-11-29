# Example Project

Demonstration suite verifying basic MakeCode micro:bit and World of Modules interactions:

1. **Variables** are initialized with `set` before using `change by`.
2. **Button `A`** lights the external **RGB LED** module red `(255, 0, 0)`.
3. **Button `B`** lights the external **RGB LED** module green `(0, 255, 0)`.
4. **Touch Logo** spawns a **360° servo** and moves it to **`25°`**.
5. **External Button** lights pixel `(2, 2)` on the micro:bit `5×5` LED matrix while held and turns it off on release.
6. *(Expected failure demo)* Attempts to set a **Potentiometer** (`#1`) to `512` and check for a melody, demonstrating failure reporting when a required module is absent.

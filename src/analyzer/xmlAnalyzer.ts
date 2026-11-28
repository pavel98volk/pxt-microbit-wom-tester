import type { ChangeBeforeSetViolation } from "./types.ts";

const EVENT_HAT_TYPES = new Set([
  "pxt-on-start",
  "device_forever",
  "basic_forever",
  "device_button_event",
  "input_on_button_pressed",
  "input_on_gesture",
  "input_on_pin_pressed",
  "input_on_logo_event",
  "input_on_sound_event",
  "loops_every_interval",
  "radio_on_received_number",
  "radio_on_received_string",
  "radio_on_received_value",
  "control_in_background",
]);

function getDirectChildren(el: Element, tagName?: string): Element[] {
  const result: Element[] = [];
  for (let i = 0; i < el.children.length; i++) {
    const child = el.children[i];
    if (!tagName || child.tagName.toLowerCase() === tagName.toLowerCase()) {
      result.push(child);
    }
  }
  return result;
}

function isDisabled(block: Element): boolean {
  return block.getAttribute("disabled") === "true";
}

function getFieldText(block: Element, fieldName: string): string | null {
  for (const child of getDirectChildren(block, "field")) {
    if (child.getAttribute("name") === fieldName) {
      return child.textContent?.trim() ?? null;
    }
  }
  return null;
}

function getStatementBlocks(block: Element): Array<{ name: string; firstBlock: Element }> {
  const result: Array<{ name: string; firstBlock: Element }> = [];
  for (const stmt of getDirectChildren(block, "statement")) {
    const first = getDirectChildren(stmt, "block")[0] ?? getDirectChildren(stmt, "shadow")[0];
    if (first) {
      result.push({
        name: stmt.getAttribute("name") ?? "",
        firstBlock: first,
      });
    }
  }
  return result;
}

function getValueChildren(block: Element): Element[] {
  const result: Element[] = [];
  for (const val of getDirectChildren(block, "value")) {
    for (const child of getDirectChildren(val, "block")) {
      result.push(child);
    }
    for (const shadow of getDirectChildren(val, "shadow")) {
      result.push(shadow);
    }
  }
  return result;
}

function getNextBlock(block: Element): Element | null {
  const next = getDirectChildren(block, "next")[0];
  if (!next) return null;
  return getDirectChildren(next, "block")[0] ?? null;
}

function isEventHatBlock(block: Element): boolean {
  const type = block.getAttribute("type") ?? "";
  if (EVENT_HAT_TYPES.has(type)) return true;
  if (type.includes("_on_") || type.startsWith("on_") || type.includes("forever")) {
    return true;
  }
  return getStatementBlocks(block).length > 0;
}

export function parseBlocksXml(xmlText: string): XMLDocument {
  const parser = new DOMParser();
  const safeXml = xmlText.trim() || "<xml xmlns=\"https://developers.google.com/blockly/xml\"></xml>";
  return parser.parseFromString(safeXml, "text/xml");
}

function collectActiveTopBlocks(doc: XMLDocument): Element[] {
  const root = doc.documentElement;
  if (!root || root.tagName.toLowerCase() === "parsererror") {
    return [];
  }
  return getDirectChildren(root, "block").filter(
    (b) => !isDisabled(b) && isEventHatBlock(b),
  );
}

export function hasActiveXmlBlocks(doc: XMLDocument): boolean {
  return collectActiveTopBlocks(doc).length > 0;
}

export function countXmlBlocks(doc: XMLDocument, blockType: string): number {
  const topBlocks = collectActiveTopBlocks(doc);
  let count = 0;

  const visitChain = (block: Element | null) => {
    let curr = block;
    while (curr) {
      if (!isDisabled(curr)) {
        if (curr.getAttribute("type") === blockType) {
          count++;
        }
        for (const valBlock of getValueChildren(curr)) {
          visitChain(valBlock);
        }
        for (const stmt of getStatementBlocks(curr)) {
          visitChain(stmt.firstBlock);
        }
      }
      curr = getNextBlock(curr);
    }
  };

  for (const top of topBlocks) {
    visitChain(top);
  }
  return count;
}

export function getXmlVariables(doc: XMLDocument): string[] {
  const vars = new Set<string>();
  const root = doc.documentElement;
  if (!root) return [];

  for (const variablesEl of getDirectChildren(root, "variables")) {
    for (const v of getDirectChildren(variablesEl, "variable")) {
      const name = v.textContent?.trim();
      if (name) vars.add(name);
    }
  }

  for (const field of Array.from(doc.getElementsByTagName("field"))) {
    if (field.getAttribute("name") === "VAR") {
      const name = field.textContent?.trim();
      if (name) vars.add(name);
    }
  }

  return Array.from(vars);
}

function describeHatLocation(hat: Element): string {
  const type = hat.getAttribute("type") ?? "handler";
  if (type === "pxt-on-start") return "on start";
  if (type === "device_forever" || type === "basic_forever") return "forever";
  return type;
}

/**
 * Walks Blockly execution trees (`pxt-on-start` first, then event hats)
 * and detects `variables_change` occurrences before a variable has been `variables_set`.
 */
export function findXmlChangeBeforeSet(doc: XMLDocument): ChangeBeforeSetViolation[] {
  const topBlocks = collectActiveTopBlocks(doc);
  const violations: ChangeBeforeSetViolation[] = [];

  const onStartBlocks = topBlocks.filter(
    (b) => b.getAttribute("type") === "pxt-on-start",
  );
  const otherHats = topBlocks.filter(
    (b) => b.getAttribute("type") !== "pxt-on-start",
  );

  const walkChain = (
    firstBlock: Element | null,
    initSet: Set<string>,
    location: string,
  ): Set<string> => {
    const initialized = new Set(initSet);
    let curr = firstBlock;

    while (curr) {
      if (!isDisabled(curr)) {
        const type = curr.getAttribute("type") ?? "";
        const blockId = curr.getAttribute("id") ?? "";

        // Check value inputs first (expressions evaluated before executing statement)
        for (const valBlock of getValueChildren(curr)) {
          walkChain(valBlock, initialized, location);
        }

        if (type === "variables_set") {
          const varName = getFieldText(curr, "VAR");
          if (varName) {
            initialized.add(varName);
          }
        } else if (type === "variables_change") {
          const varName = getFieldText(curr, "VAR");
          if (varName && !initialized.has(varName)) {
            violations.push({
              variable: varName,
              blockId,
              location,
            });
          }
        } else if (type === "controls_if") {
          // Conservative branching: variables set in all branches (when else exists) count after `if`,
          // while each branch sees `initialized` independently.
          const stmts = getStatementBlocks(curr);
          const hasElse = stmts.some((s) => s.name === "ELSE");
          const branchSets: Set<string>[] = [];

          for (const stmt of stmts) {
            branchSets.push(walkChain(stmt.firstBlock, initialized, location));
          }

          if (hasElse && branchSets.length > 0) {
            for (const candidate of branchSets[0]) {
              if (branchSets.every((set) => set.has(candidate))) {
                initialized.add(candidate);
              }
            }
          }
        } else if (type === "pxt_controls_for" || type === "controls_for" || type === "controls_repeat_ext") {
          const loopVar = getFieldText(curr, "VAR");
          const loopInit = new Set(initialized);
          if (loopVar) loopInit.add(loopVar);
          for (const stmt of getStatementBlocks(curr)) {
            walkChain(stmt.firstBlock, loopInit, location);
          }
        } else {
          for (const stmt of getStatementBlocks(curr)) {
            const inner = walkChain(stmt.firstBlock, initialized, location);
            if (type === "pxt-on-start") {
              for (const v of inner) initialized.add(v);
            }
          }
        }
      }

      curr = getNextBlock(curr);
    }

    return initialized;
  };

  let onStartInitialized = new Set<string>();
  for (const startBlock of onStartBlocks) {
    // `pxt-on-start` uses `<statement name="HANDLER">` and occasionally `<next>`
    for (const stmt of getStatementBlocks(startBlock)) {
      const inner = walkChain(stmt.firstBlock, onStartInitialized, "on start");
      for (const v of inner) onStartInitialized.add(v);
    }
    const nextAfterStart = getNextBlock(startBlock);
    if (nextAfterStart) {
      onStartInitialized = walkChain(nextAfterStart, onStartInitialized, "on start");
    }
  }

  for (const hat of otherHats) {
    const loc = describeHatLocation(hat);
    for (const stmt of getStatementBlocks(hat)) {
      walkChain(stmt.firstBlock, onStartInitialized, loc);
    }
    const nextAfterHat = getNextBlock(hat);
    if (nextAfterHat) {
      walkChain(nextAfterHat, onStartInitialized, loc);
    }
  }

  return violations;
}

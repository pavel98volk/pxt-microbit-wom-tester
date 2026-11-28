import { parse, type ParserOptions } from "@babel/parser";
import type { CallOccurrence, ChangeBeforeSetViolation } from "./types.ts";

interface AstNode {
  type: string;
  loc?: { start: { line: number; column: number } } | null;
  [key: string]: unknown;
}

const PARSER_OPTIONS: ParserOptions = {
  sourceType: "module",
  plugins: ["typescript"],
  errorRecovery: true,
};

const EVENT_REGISTER_PREFIXES = [
  "basic.forever",
  "input.on",
  "loops.everyInterval",
  "radio.on",
  "control.inBackground",
  "pins.onPulsed",
  "music.onEvent",
];

function isAstNode(val: unknown): val is AstNode {
  return typeof val === "object" && val !== null && typeof (val as AstNode).type === "string";
}

function getCalleeName(node: AstNode): string {
  if (node.type === "Identifier") {
    return String(node.name ?? "");
  }
  if (node.type === "MemberExpression" && !node.computed) {
    const obj = isAstNode(node.object) ? getCalleeName(node.object) : "";
    const prop = isAstNode(node.property) ? getCalleeName(node.property) : "";
    if (obj && prop) return `${obj}.${prop}`;
    return prop || obj;
  }
  if (node.type === "ThisExpression") {
    return "this";
  }
  return "";
}

function sourceSlice(source: string, node: unknown): string {
  if (!isAstNode(node)) return "";
  const start = typeof node.start === "number" ? node.start : undefined;
  const end = typeof node.end === "number" ? node.end : undefined;
  if (start !== undefined && end !== undefined) {
    return source.slice(start, end);
  }
  return "";
}

function isEventRegistrationStmt(stmt: AstNode): boolean {
  if (stmt.type !== "ExpressionStatement" || !isAstNode(stmt.expression)) {
    return false;
  }
  const expr = stmt.expression;
  if (expr.type !== "CallExpression" || !isAstNode(expr.callee)) {
    return false;
  }
  const callee = getCalleeName(expr.callee);
  return EVENT_REGISTER_PREFIXES.some((prefix) => callee.startsWith(prefix));
}

function collectFunctionMap(programBody: AstNode[]): Map<string, AstNode> {
  const fns = new Map<string, AstNode>();
  for (const stmt of programBody) {
    if (stmt.type === "FunctionDeclaration" && isAstNode(stmt.id)) {
      const name = String(stmt.id.name ?? "");
      if (name) fns.set(name, stmt);
    } else if (stmt.type === "VariableDeclaration" && Array.isArray(stmt.declarations)) {
      for (const decl of stmt.declarations) {
        if (
          isAstNode(decl) &&
          isAstNode(decl.id) &&
          isAstNode(decl.init) &&
          (decl.init.type === "ArrowFunctionExpression" || decl.init.type === "FunctionExpression")
        ) {
          const name = String(decl.id.name ?? "");
          if (name) fns.set(name, decl.init);
        }
      }
    }
  }
  return fns;
}

export function parseTsAst(mainTs: string): AstNode | null {
  if (!mainTs.trim()) return null;
  try {
    return parse(mainTs, PARSER_OPTIONS) as unknown as AstNode;
  } catch {
    return null;
  }
}

export function findTsCalls(mainTs: string, calleeName: string): CallOccurrence[] {
  const ast = parseTsAst(mainTs);
  if (!ast || !isAstNode(ast.program) || !Array.isArray(ast.program.body)) {
    return [];
  }

  const results: CallOccurrence[] = [];

  const visit = (node: unknown, scope: string) => {
    if (Array.isArray(node)) {
      for (const item of node) visit(item, scope);
      return;
    }
    if (!isAstNode(node)) return;

    let nextScope = scope;
    if (node.type === "FunctionDeclaration" && isAstNode(node.id)) {
      nextScope = String(node.id.name ?? scope);
    } else if (node.type === "CallExpression" && isAstNode(node.callee)) {
      const name = getCalleeName(node.callee);
      if (name === calleeName) {
        const args = Array.isArray(node.arguments)
          ? node.arguments.map((a) => sourceSlice(mainTs, a))
          : [];
        results.push({
          callee: name,
          args,
          scope,
          line: node.loc?.start?.line ?? 0,
        });
      }
      if (EVENT_REGISTER_PREFIXES.some((p) => name.startsWith(p))) {
        nextScope = name;
      }
    }

    for (const [k, v] of Object.entries(node)) {
      if (k === "loc" || k === "start" || k === "end" || k === "type") continue;
      visit(v, nextScope);
    }
  };

  for (const stmt of ast.program.body as AstNode[]) {
    const scope = isEventRegistrationStmt(stmt)
      ? getCalleeName((stmt.expression as AstNode).callee as AstNode)
      : "on start";
    visit(stmt, scope);
  }

  return results;
}

export function getTsVariables(mainTs: string): string[] {
  const ast = parseTsAst(mainTs);
  if (!ast || !isAstNode(ast.program) || !Array.isArray(ast.program.body)) {
    return [];
  }

  const vars = new Set<string>();
  const visit = (node: unknown) => {
    if (Array.isArray(node)) {
      for (const item of node) visit(item);
      return;
    }
    if (!isAstNode(node)) return;
    if (node.type === "VariableDeclarator" && isAstNode(node.id) && node.id.type === "Identifier") {
      const init = node.init;
      if (
        !isAstNode(init) ||
        (init.type !== "ArrowFunctionExpression" && init.type !== "FunctionExpression")
      ) {
        vars.add(String(node.id.name ?? ""));
      }
    }
    for (const [k, v] of Object.entries(node)) {
      if (k === "loc" || k === "start" || k === "end" || k === "type") continue;
      visit(v);
    }
  };

  visit(ast.program.body);
  return Array.from(vars).filter(Boolean);
}

/**
 * Fallback static check for pure-TypeScript projects (without Blockly XML)
 * verifying variables are assigned before compound mutation (`+=`, `-=`, `++`, `--`).
 */
export function findTsChangeBeforeSet(mainTs: string): ChangeBeforeSetViolation[] {
  const ast = parseTsAst(mainTs);
  if (!ast || !isAstNode(ast.program) || !Array.isArray(ast.program.body)) {
    return [];
  }

  const body = ast.program.body as AstNode[];
  const fnMap = collectFunctionMap(body);
  const violations: ChangeBeforeSetViolation[] = [];
  const startupStmts = body.filter(
    (s) => s.type !== "FunctionDeclaration" && !isEventRegistrationStmt(s),
  );
  const eventStmts = body.filter((s) => isEventRegistrationStmt(s));

  const walkNode = (
    node: unknown,
    initialized: Set<string>,
    location: string,
    callStack: Set<string>,
  ): void => {
    if (Array.isArray(node)) {
      for (const item of node) walkNode(item, initialized, location, callStack);
      return;
    }
    if (!isAstNode(node)) return;

    if (node.type === "VariableDeclarator" && isAstNode(node.id) && node.id.type === "Identifier") {
      if (node.init !== null && node.init !== undefined) {
        walkNode(node.init, initialized, location, callStack);
        initialized.add(String(node.id.name));
      }
      return;
    }

    if (node.type === "AssignmentExpression" && isAstNode(node.left) && node.left.type === "Identifier") {
      const varName = String(node.left.name);
      walkNode(node.right, initialized, location, callStack);
      if (node.operator === "=") {
        initialized.add(varName);
      } else if (!initialized.has(varName)) {
        violations.push({
          variable: varName,
          blockId: `ts-line-${node.loc?.start?.line ?? 0}`,
          location,
        });
      }
      return;
    }

    if (node.type === "UpdateExpression" && isAstNode(node.argument) && node.argument.type === "Identifier") {
      const varName = String(node.argument.name);
      if (!initialized.has(varName)) {
        violations.push({
          variable: varName,
          blockId: `ts-line-${node.loc?.start?.line ?? 0}`,
          location,
        });
      }
      return;
    }

    if (node.type === "CallExpression" && isAstNode(node.callee)) {
      walkNode(node.arguments, initialized, location, callStack);
      const callee = getCalleeName(node.callee);
      const targetFn = fnMap.get(callee);
      if (targetFn && !callStack.has(callee)) {
        callStack.add(callee);
        walkNode(targetFn.body, initialized, location, callStack);
        callStack.delete(callee);
      }
      return;
    }

    for (const [k, v] of Object.entries(node)) {
      if (k === "loc" || k === "start" || k === "end" || k === "type") continue;
      if (
        (node.type === "ArrowFunctionExpression" || node.type === "FunctionExpression") &&
        k === "body"
      ) {
        continue;
      }
      walkNode(v, initialized, location, callStack);
    }
  };

  const startupInit = new Set<string>();
  for (const stmt of startupStmts) {
    walkNode(stmt, startupInit, "on start", new Set());
  }

  for (const stmt of eventStmts) {
    const call = stmt.expression as AstNode;
    const loc = getCalleeName(call.callee as AstNode);
    const args = Array.isArray(call.arguments) ? (call.arguments as AstNode[]) : [];
    const handlerInit = new Set(startupInit);
    for (const arg of args) {
      if (arg.type === "ArrowFunctionExpression" || arg.type === "FunctionExpression") {
        walkNode(arg.body, handlerInit, loc, new Set());
      }
    }
  }

  return violations;
}

/**
 * Checks whether `firstCall` is guaranteed to run before any `secondCalls` in reachable
 * execution paths (evaluating top-level startup statements before registered event handlers).
 */
export function isTsCalledBefore(
  mainTs: string,
  firstCall: string,
  secondCalls: string | string[],
): boolean {
  const ast = parseTsAst(mainTs);
  if (!ast || !isAstNode(ast.program) || !Array.isArray(ast.program.body)) {
    return false;
  }

  const targets = new Set(Array.isArray(secondCalls) ? secondCalls : [secondCalls]);
  const body = ast.program.body as AstNode[];
  const fnMap = collectFunctionMap(body);

  const startupStmts = body.filter(
    (s) => s.type !== "FunctionDeclaration" && !isEventRegistrationStmt(s),
  );
  const eventStmts = body.filter((s) => isEventRegistrationStmt(s));

  let seenFirstInStartup = false;
  let secondBeforeFirst = false;

  const scanExpressionOrder = (
    node: unknown,
    seenFirstRef: { value: boolean },
    callStack: Set<string>,
  ): void => {
    if (secondBeforeFirst) return;
    if (Array.isArray(node)) {
      for (const item of node) scanExpressionOrder(item, seenFirstRef, callStack);
      return;
    }
    if (!isAstNode(node)) return;

    if (node.type === "IfStatement") {
      scanExpressionOrder(node.test, seenFirstRef, callStack);
      const beforeBranch = seenFirstRef.value;
      const consSeen = { value: beforeBranch };
      scanExpressionOrder(node.consequent, consSeen, callStack);
      const altSeen = { value: beforeBranch };
      if (node.alternate) {
        scanExpressionOrder(node.alternate, altSeen, callStack);
      }
      // Only consider `firstCall` guaranteed after an `if` if BOTH branches ensure it (when else exists)
      if (node.alternate) {
        seenFirstRef.value = consSeen.value && altSeen.value;
      } else {
        seenFirstRef.value = beforeBranch;
      }
      return;
    }

    if (node.type === "CallExpression" && isAstNode(node.callee)) {
      // Arguments evaluate before the call itself
      scanExpressionOrder(node.arguments, seenFirstRef, callStack);
      const callee = getCalleeName(node.callee);

      if (callee === firstCall) {
        seenFirstRef.value = true;
      } else if (targets.has(callee)) {
        if (!seenFirstRef.value) {
          secondBeforeFirst = true;
        }
      }

      const helperFn = fnMap.get(callee);
      if (helperFn && !callStack.has(callee)) {
        callStack.add(callee);
        scanExpressionOrder(helperFn.body, seenFirstRef, callStack);
        callStack.delete(callee);
      }
      return;
    }

    if (node.type === "ArrowFunctionExpression" || node.type === "FunctionExpression") {
      return;
    }

    for (const [k, v] of Object.entries(node)) {
      if (k === "loc" || k === "start" || k === "end" || k === "type") continue;
      scanExpressionOrder(v, seenFirstRef, callStack);
    }
  };

  const startupRef = { value: false };
  for (const stmt of startupStmts) {
    scanExpressionOrder(stmt, startupRef, new Set());
    if (secondBeforeFirst) return false;
  }
  seenFirstInStartup = startupRef.value;

  let seenFirstAnywhere = seenFirstInStartup;

  for (const stmt of eventStmts) {
    const call = stmt.expression as AstNode;
    const args = Array.isArray(call.arguments) ? (call.arguments as AstNode[]) : [];
    for (const arg of args) {
      if (arg.type === "ArrowFunctionExpression" || arg.type === "FunctionExpression") {
        const handlerRef = { value: seenFirstInStartup };
        scanExpressionOrder(arg.body, handlerRef, new Set());
        if (secondBeforeFirst) return false;
        if (handlerRef.value) seenFirstAnywhere = true;
      }
    }
  }

  return seenFirstAnywhere && !secondBeforeFirst;
}

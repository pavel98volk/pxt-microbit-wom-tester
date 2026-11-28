import type { CodeAnalyzer, ProjectFiles } from "./types.ts";
import {
  countXmlBlocks,
  findXmlChangeBeforeSet,
  getXmlVariables,
  hasActiveXmlBlocks,
  parseBlocksXml,
} from "./xmlAnalyzer.ts";
import {
  findTsCalls,
  findTsChangeBeforeSet,
  getTsVariables,
  isTsCalledBefore,
} from "./tsAnalyzer.ts";

export type {
  CallOccurrence,
  ChangeBeforeSetViolation,
  CodeAnalyzer,
  ProjectFiles,
} from "./types.ts";

export function createCodeAnalyzer(files: ProjectFiles): CodeAnalyzer {
  const mainTs = files.mainTs ?? "";
  const blocksXml = files.blocksXml ?? "";
  const pxtJson = files.pxtJson ?? {};
  const blocksDoc = parseBlocksXml(blocksXml);
  const useXmlForVars = hasActiveXmlBlocks(blocksDoc);

  return {
    mainTs,
    blocksXml,
    blocksDoc,
    pxtJson,

    findChangeBeforeSet() {
      if (useXmlForVars) {
        return findXmlChangeBeforeSet(blocksDoc);
      }
      return findTsChangeBeforeSet(mainTs);
    },

    isVariableSetBeforeChange(variableName: string): boolean {
      const issues = this.findChangeBeforeSet();
      return !issues.some((issue) => issue.variable === variableName);
    },

    isCalledBefore(firstCall: string, secondCalls: string | string[]): boolean {
      return isTsCalledBefore(mainTs, firstCall, secondCalls);
    },

    usesBlock(blockType: string): boolean {
      return countXmlBlocks(blocksDoc, blockType) > 0;
    },

    countBlocks(blockType: string): number {
      return countXmlBlocks(blocksDoc, blockType);
    },

    hasCall(calleeName: string): boolean {
      return findTsCalls(mainTs, calleeName).length > 0;
    },

    findCalls(calleeName: string) {
      return findTsCalls(mainTs, calleeName);
    },

    getVariables(): string[] {
      const merged = new Set<string>([
        ...getXmlVariables(blocksDoc),
        ...getTsVariables(mainTs),
      ]);
      return Array.from(merged);
    },

    hasExtension(extensionName: string): boolean {
      const deps = pxtJson.dependencies;
      if (!deps || typeof deps !== "object") return false;
      const target = extensionName.toLowerCase();
      return Object.keys(deps).some((key) => key.toLowerCase() === target);
    },
  };
}

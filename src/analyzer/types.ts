export interface ProjectFiles {
  mainTs: string;
  blocksXml: string;
  pxtJson: Record<string, unknown>;
}

export interface ChangeBeforeSetViolation {
  variable: string;
  blockId: string;
  location: string;
}

export interface CallOccurrence {
  callee: string;
  args: string[];
  scope: string;
  line: number;
}

export interface CodeAnalyzer {
  readonly mainTs: string;
  readonly blocksXml: string;
  readonly blocksDoc: XMLDocument;
  readonly pxtJson: Record<string, unknown>;
  findChangeBeforeSet(): ChangeBeforeSetViolation[];
  isVariableSetBeforeChange(variableName: string): boolean;
  isCalledBefore(firstCall: string, secondCalls: string | string[]): boolean;
  usesBlock(blockType: string): boolean;
  countBlocks(blockType: string): number;
  hasCall(calleeName: string): boolean;
  findCalls(calleeName: string): CallOccurrence[];
  getVariables(): string[];
  hasExtension(extensionName: string): boolean;
}

"use client";

import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "@/components/ui/resizable";
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";

// Opcode name mapping
const OPCODE_NAMES: Record<number, string> = {
  0x00: "STOP", 0x01: "ADD", 0x02: "MUL", 0x03: "SUB", 0x04: "DIV",
  0x05: "SDIV", 0x06: "MOD", 0x07: "SMOD", 0x08: "ADDMOD", 0x09: "MULMOD",
  0x0a: "EXP", 0x0b: "SIGNEXTEND",
  0x10: "LT", 0x11: "GT", 0x12: "SLT", 0x13: "SGT", 0x14: "EQ",
  0x15: "ISZERO", 0x16: "AND", 0x17: "OR", 0x18: "XOR", 0x19: "NOT",
  0x1a: "BYTE", 0x1b: "SHL", 0x1c: "SHR", 0x1d: "SAR",
  0x20: "KECCAK256",
  0x30: "ADDRESS", 0x31: "BALANCE", 0x32: "ORIGIN", 0x33: "CALLER",
  0x34: "CALLVALUE", 0x35: "CALLDATALOAD", 0x36: "CALLDATASIZE",
  0x37: "CALLDATACOPY", 0x38: "CODESIZE", 0x39: "CODECOPY", 0x3a: "GASPRICE",
  0x3b: "EXTCODESIZE", 0x3c: "EXTCODECOPY", 0x3d: "RETURNDATASIZE",
  0x3e: "RETURNDATACOPY", 0x3f: "EXTCODEHASH",
  0x40: "BLOCKHASH", 0x41: "COINBASE", 0x42: "TIMESTAMP", 0x43: "NUMBER",
  0x44: "PREVRANDAO", 0x45: "GASLIMIT", 0x46: "CHAINID", 0x47: "SELFBALANCE",
  0x48: "BASEFEE", 0x49: "BLOBHASH", 0x4a: "BLOBBASEFEE",
  0x50: "POP", 0x51: "MLOAD", 0x52: "MSTORE", 0x53: "MSTORE8",
  0x54: "SLOAD", 0x55: "SSTORE", 0x56: "JUMP", 0x57: "JUMPI",
  0x58: "PC", 0x59: "MSIZE", 0x5a: "GAS", 0x5b: "JUMPDEST",
  0x5c: "TLOAD", 0x5d: "TSTORE", 0x5e: "MCOPY", 0x5f: "PUSH0",
  0x60: "PUSH1", 0x61: "PUSH2", 0x62: "PUSH3", 0x63: "PUSH4",
  0x64: "PUSH5", 0x65: "PUSH6", 0x66: "PUSH7", 0x67: "PUSH8",
  0x68: "PUSH9", 0x69: "PUSH10", 0x6a: "PUSH11", 0x6b: "PUSH12",
  0x6c: "PUSH13", 0x6d: "PUSH14", 0x6e: "PUSH15", 0x6f: "PUSH16",
  0x70: "PUSH17", 0x71: "PUSH18", 0x72: "PUSH19", 0x73: "PUSH20",
  0x74: "PUSH21", 0x75: "PUSH22", 0x76: "PUSH23", 0x77: "PUSH24",
  0x78: "PUSH25", 0x79: "PUSH26", 0x7a: "PUSH27", 0x7b: "PUSH28",
  0x7c: "PUSH29", 0x7d: "PUSH30", 0x7e: "PUSH31", 0x7f: "PUSH32",
  0x80: "DUP1", 0x81: "DUP2", 0x82: "DUP3", 0x83: "DUP4",
  0x84: "DUP5", 0x85: "DUP6", 0x86: "DUP7", 0x87: "DUP8",
  0x88: "DUP9", 0x89: "DUP10", 0x8a: "DUP11", 0x8b: "DUP12",
  0x8c: "DUP13", 0x8d: "DUP14", 0x8e: "DUP15", 0x8f: "DUP16",
  0x90: "SWAP1", 0x91: "SWAP2", 0x92: "SWAP3", 0x93: "SWAP4",
  0x94: "SWAP5", 0x95: "SWAP6", 0x96: "SWAP7", 0x97: "SWAP8",
  0x98: "SWAP9", 0x99: "SWAP10", 0x9a: "SWAP11", 0x9b: "SWAP12",
  0x9c: "SWAP13", 0x9d: "SWAP14", 0x9e: "SWAP15", 0x9f: "SWAP16",
  0xa0: "LOG0", 0xa1: "LOG1", 0xa2: "LOG2", 0xa3: "LOG3", 0xa4: "LOG4",
  0xf0: "CREATE", 0xf1: "CALL", 0xf2: "CALLCODE", 0xf3: "RETURN",
  0xf4: "DELEGATECALL", 0xf5: "CREATE2", 0xfa: "STATICCALL",
  0xfd: "REVERT", 0xfe: "INVALID", 0xff: "SELFDESTRUCT",
};

// Get push size from opcode
function getPushSize(opcode: number): number {
  if (opcode >= 0x60 && opcode <= 0x7f) {
    return opcode - 0x5f;
  }
  return 0;
}

// Parse bytecode into opcodes
interface ParsedOpcode {
  pc: number;
  opcode: number;
  op: string;
  value: string;
}

function parseBytecode(bytecodeHex: string): ParsedOpcode[] {
  const bytecode = bytecodeHex.startsWith("0x") ? bytecodeHex.slice(2) : bytecodeHex;
  const opcodes: ParsedOpcode[] = [];
  let pc = 0;

  while (pc * 2 < bytecode.length) {
    const opcodeByte = parseInt(bytecode.slice(pc * 2, pc * 2 + 2), 16);
    const pushSize = getPushSize(opcodeByte);
    let value = "";

    if (pushSize > 0) {
      value = "0x" + bytecode.slice((pc + 1) * 2, (pc + 1 + pushSize) * 2);
    }

    opcodes.push({
      pc,
      opcode: opcodeByte,
      op: OPCODE_NAMES[opcodeByte] || `UNKNOWN(0x${opcodeByte.toString(16)})`,
      value,
    });

    pc += 1 + pushSize;
  }

  return opcodes;
}

// Types
interface ContextBytecode {
  context_id: number;
  is_create: boolean;
  address: string;
  bytecode: {
    LegacyAnalyzed: {
      bytecode: string;
    };
  };
}

interface StepOutput {
  context_id: number;
  pc: number;
  opcode: number;
  step_count: number;
  stack: string[];
  memory: number[];
  storage?: Record<string, string>;
}

interface Frame {
  id: number;
  address: string;
  isCreate: boolean;
  opcodes: ParsedOpcode[];
  steps: StepOutput[];
}

// Format memory as hex lines with byte spacing
function formatMemory(memory: number[]): { offset: string; value: string }[] {
  if (!memory || memory.length === 0) return [];
  
  const lines: { offset: string; value: string }[] = [];
  for (let i = 0; i < memory.length; i += 32) {
    const chunk = memory.slice(i, i + 32);
    // Add space between each byte for readability
    const hex = chunk.map(b => b.toString(16).padStart(2, "0")).join(" ");
    lines.push({
      offset: "0x" + i.toString(16).padStart(2, "0"),
      value: hex,
    });
  }
  return lines;
}

// Format stack value: pad to 64 hex chars (32 bytes)
function formatStackValue(value: string): string {
  // Remove 0x prefix if present
  const hex = value.startsWith("0x") ? value.slice(2) : value;
  // Pad to 64 characters
  return "0x" + hex.padStart(64, "0");
}

export default function Home() {
  const [currentStep, setCurrentStep] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [playSpeed, setPlaySpeed] = useState(500);
  const [activeFrameId, setActiveFrameId] = useState<number>(1);
  const [frames, setFrames] = useState<Map<number, Frame>>(new Map());
  const [steps, setSteps] = useState<StepOutput[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const opcodeListRef = useRef<HTMLDivElement>(null);

  // Load data on mount
  useEffect(() => {
    async function loadData() {
      try {
        // Load context bytecode
        const contextRes = await fetch("/api/data?file=context_bytecode");
        const contextLines: ContextBytecode[] = await contextRes.json();
        
        // Load step output
        const stepRes = await fetch("/api/data?file=step_output");
        const stepLines: StepOutput[] = await stepRes.json();
        
        setSteps(stepLines);

        // Build frames
        const frameMap = new Map<number, Frame>();
        
        for (const ctx of contextLines) {
          const bytecodeHex = ctx.bytecode.LegacyAnalyzed.bytecode;
          const opcodes = parseBytecode(bytecodeHex);
          
          // Get steps for this frame
          const frameSteps = stepLines.filter(s => s.context_id === ctx.context_id);
          
          frameMap.set(ctx.context_id, {
            id: ctx.context_id,
            address: ctx.address,
            isCreate: ctx.is_create,
            opcodes,
            steps: frameSteps,
          });
        }
        
        setFrames(frameMap);
        
        // Set initial active frame
        if (stepLines.length > 0) {
          setActiveFrameId(stepLines[0].context_id);
        }
        
        setIsLoading(false);
      } catch (error) {
        console.error("Failed to load data:", error);
        setIsLoading(false);
      }
    }
    
    loadData();
  }, []);

  const totalSteps = steps.length;
  const currentStepData = steps[currentStep];

  // Auto-switch frame when stepping
  useEffect(() => {
    if (currentStepData && currentStepData.context_id !== activeFrameId) {
      setActiveFrameId(currentStepData.context_id);
    }
  }, [currentStepData, activeFrameId]);

  const activeFrame = frames.get(activeFrameId);
  
  // Get current frame's opcode index based on PC
  const currentOpcodeIndex = useMemo(() => {
    if (!activeFrame || !currentStepData) return -1;
    return activeFrame.opcodes.findIndex(op => op.pc === currentStepData.pc);
  }, [activeFrame, currentStepData]);

  // Pre-compute executed PCs for current frame (for highlighting)
  const executedPCs = useMemo(() => {
    if (!activeFrame || !currentStepData) return new Set<number>();
    const pcs = new Set<number>();
    for (const step of activeFrame.steps) {
      if (step.step_count < currentStepData.step_count) {
        pcs.add(step.pc);
      }
    }
    return pcs;
  }, [activeFrame, currentStepData]);

  // Auto-scroll to current opcode
  useEffect(() => {
    if (currentOpcodeIndex >= 0 && opcodeListRef.current) {
      const element = opcodeListRef.current.querySelector(`[data-opcode-index="${currentOpcodeIndex}"]`);
      if (element) {
        element.scrollIntoView({ behavior: "auto", block: "center" });
      }
    }
  }, [currentOpcodeIndex, activeFrameId]);

  // Current stack and memory from step data
  const currentStack = currentStepData?.stack || [];
  const currentMemory = formatMemory(currentStepData?.memory || []);
  const currentStorage = currentStepData?.storage || {};

  const goToStart = useCallback(() => {
    setCurrentStep(0);
    setIsPlaying(false);
  }, []);

  const goToEnd = useCallback(() => {
    setCurrentStep(totalSteps - 1);
    setIsPlaying(false);
  }, [totalSteps]);

  const stepBack = useCallback(() => {
    setCurrentStep((prev) => Math.max(0, prev - 1));
  }, []);

  const stepForward = useCallback(() => {
    setCurrentStep((prev) => Math.min(totalSteps - 1, prev + 1));
  }, [totalSteps]);

  const togglePlay = useCallback(() => {
    setIsPlaying((prev) => !prev);
  }, []);

  // Auto-play effect
  useEffect(() => {
    if (!isPlaying) return;

    const interval = setInterval(() => {
      setCurrentStep((prev) => {
        if (prev >= totalSteps - 1) {
          setIsPlaying(false);
          return prev;
        }
        return prev + 1;
      });
    }, playSpeed);

    return () => clearInterval(interval);
  }, [isPlaying, playSpeed, totalSteps]);

  // Get frame tabs sorted by ID
  const sortedFrameIds = useMemo(() => {
    return Array.from(frames.keys()).sort((a, b) => a - b);
  }, [frames]);

  if (isLoading) {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-background">
        <div className="text-muted-foreground">Loading EVM trace data...</div>
      </div>
    );
  }

  if (steps.length === 0) {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-background">
        <div className="text-muted-foreground">No trace data found</div>
      </div>
    );
  }

  return (
    <div className="flex h-screen w-screen flex-col bg-background">
      {/* Frame Tabs */}
      <div className="flex items-center gap-1 border-b px-4 py-1 bg-muted/30 overflow-x-auto">
        <span className="text-sm text-muted-foreground mr-2 whitespace-nowrap">Frames:</span>
        {sortedFrameIds.map((frameId) => {
          const frame = frames.get(frameId);
          const isActive = frameId === activeFrameId;
          const isCurrent = currentStepData?.context_id === frameId;
          
          return (
            <Button
              key={frameId}
              variant={isActive ? "default" : "ghost"}
              size="sm"
              className={`h-7 px-3 text-xs shrink-0 ${isCurrent && !isActive ? "ring-2 ring-primary ring-offset-1" : ""}`}
              onClick={() => setActiveFrameId(frameId)}
            >
              <span className={`inline-block h-2 w-2 rounded-full mr-1.5 ${frame?.isCreate ? "bg-green-500" : "bg-blue-500"}`} />
              Frame {frameId}
              {frame?.isCreate && <Badge variant="outline" className="ml-1.5 text-[10px] px-1">CREATE</Badge>}
            </Button>
          );
        })}
      </div>

      {/* 播放控制栏 */}
      <div className="flex items-center gap-4 border-b px-4 py-2">
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="icon" onClick={goToStart} title="Go to start">
            <SkipBack className="h-4 w-4" />
          </Button>
          <Button variant="ghost" size="icon" onClick={stepBack} title="Step back">
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <Button
            variant={isPlaying ? "secondary" : "default"}
            size="icon"
            onClick={togglePlay}
            title={isPlaying ? "Pause" : "Play"}
          >
            {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
          </Button>
          <Button variant="ghost" size="icon" onClick={stepForward} title="Step forward">
            <ChevronRight className="h-4 w-4" />
          </Button>
          <Button variant="ghost" size="icon" onClick={goToEnd} title="Go to end">
            <SkipForward className="h-4 w-4" />
          </Button>
        </div>

        <div className="flex flex-1 items-center gap-3">
          <span className="text-sm text-muted-foreground whitespace-nowrap">
            Step {currentStep + 1} / {totalSteps}
          </span>
          <Slider
            value={[currentStep]}
            onValueChange={([value]) => setCurrentStep(value)}
            max={totalSteps - 1}
            step={1}
            className="flex-1 max-w-md"
          />
        </div>

        <div className="flex items-center gap-2">
          <span className="text-sm text-muted-foreground">Speed:</span>
          <select
            value={playSpeed}
            onChange={(e) => setPlaySpeed(Number(e.target.value))}
            className="rounded border bg-background px-2 py-1 text-sm"
          >
            <option value={1000}>0.5x</option>
            <option value={500}>1x</option>
            <option value={250}>2x</option>
            <option value={100}>5x</option>
          </select>
        </div>

        <div className="flex items-center gap-2 text-sm">
          <Badge variant="outline">
            PC: {currentStepData?.pc}
          </Badge>
          <Badge variant="secondary">
            {OPCODE_NAMES[currentStepData?.opcode] || "UNKNOWN"}
          </Badge>
          <Badge variant="outline" className="text-xs">
            Context: {currentStepData?.context_id}
          </Badge>
        </div>
      </div>

      {/* 主内容区 */}
      <div className="flex-1 p-2">
        <ResizablePanelGroup direction="horizontal" className="h-full rounded-lg border">
          {/* 左侧 - Opcodes */}
          <ResizablePanel defaultSize={25} minSize={15}>
            <Card className="flex h-full min-h-0 flex-col rounded-none border-0">
              <CardHeader className="flex-shrink-0 pb-2">
                <CardTitle className="flex items-center gap-2 text-sm font-medium">
                  <span className={`inline-block h-2 w-2 rounded-full ${activeFrame?.isCreate ? "bg-green-500" : "bg-blue-500"}`} />
                  Opcodes - Frame {activeFrameId}
                  <Badge variant="secondary" className="ml-auto">
                    {activeFrame?.opcodes.length || 0} ops
                  </Badge>
                </CardTitle>
                {activeFrame && (
                  <div className="text-xs text-muted-foreground font-mono truncate">
                    {activeFrame.address}
                  </div>
                )}
              </CardHeader>
              <CardContent className="relative flex-1 min-h-0 p-0">
                <div className="absolute inset-0 overflow-auto">
                  <div className="space-y-0.5 p-2" ref={opcodeListRef}>
                    {activeFrame?.opcodes.map((op, index) => {
                      const isCurrentPc = currentStepData?.context_id === activeFrameId && op.pc === currentStepData?.pc;
                      const isExecuted = executedPCs.has(op.pc);
                      
                      return (
                        <div
                          key={index}
                          data-opcode-index={index}
                          className={`flex items-center gap-2 rounded px-2 py-1 font-mono text-xs ${
                            isCurrentPc
                              ? "bg-primary text-primary-foreground"
                              : isExecuted
                              ? "text-muted-foreground bg-muted/30"
                              : "hover:bg-muted"
                          }`}
                        >
                          <span className="w-10 text-right opacity-50">{op.pc}</span>
                          <span className="w-24 font-semibold">{op.op}</span>
                          <span className="flex-1 truncate text-muted-foreground">
                            {op.value}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </CardContent>
            </Card>
          </ResizablePanel>

          <ResizableHandle withHandle />

          {/* 中间 - Stack & Memory */}
          <ResizablePanel defaultSize={45} minSize={25}>
            <ResizablePanelGroup direction="vertical">
              {/* Stack */}
              <ResizablePanel defaultSize={40} minSize={20}>
                <Card className="flex h-full min-h-0 flex-col rounded-none border-0 border-b">
                  <CardHeader className="flex-shrink-0 pb-2">
                    <CardTitle className="flex items-center gap-2 text-sm font-medium">
                      <span className="inline-block h-2 w-2 rounded-full bg-blue-500" />
                      Stack
                      <Badge variant="outline" className="ml-auto">
                        {currentStack.length} items
                      </Badge>
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="relative flex-1 min-h-0 p-0">
                    <div className="absolute inset-0 overflow-auto">
                      <div className="space-y-1 p-2">
                        {[...currentStack].reverse().map((item, index) => {
                          const stackIndex = currentStack.length - 1 - index;
                          return (
                            <div
                              key={stackIndex}
                              className="flex items-center gap-2 rounded bg-muted/50 px-2 py-1 font-mono text-xs"
                            >
                              <span className="w-6 text-right text-muted-foreground">
                                {stackIndex}
                              </span>
                              <span className="flex-1 truncate">{formatStackValue(item)}</span>
                            </div>
                          );
                        })}
                        {currentStack.length === 0 && (
                          <div className="py-8 text-center text-sm text-muted-foreground">
                            Stack is empty
                          </div>
                        )}
                      </div>
                    </div>
                  </CardContent>
                </Card>
              </ResizablePanel>

              <ResizableHandle withHandle />

              {/* Memory */}
              <ResizablePanel defaultSize={60} minSize={20}>
                <Card className="flex h-full min-h-0 flex-col rounded-none border-0">
                  <CardHeader className="flex-shrink-0 pb-2">
                    <CardTitle className="flex items-center gap-2 text-sm font-medium">
                      <span className="inline-block h-2 w-2 rounded-full bg-purple-500" />
                      Memory
                      <Badge variant="outline" className="ml-auto">
                        {currentMemory.length * 32} bytes
                      </Badge>
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="relative flex-1 min-h-0 p-0">
                    <div className="absolute inset-0 overflow-auto">
                      <div className="space-y-0.5 p-2">
                        {currentMemory.map((mem, index) => (
                          <div
                            key={index}
                            className="flex items-center gap-2 rounded px-2 py-1 font-mono text-xs hover:bg-muted/50"
                          >
                            <span className="w-10 text-muted-foreground">
                              {mem.offset}
                            </span>
                            <span className="flex-1 break-all">{mem.value}</span>
                          </div>
                        ))}
                        {currentMemory.length === 0 && (
                          <div className="py-8 text-center text-sm text-muted-foreground">
                            Memory is empty
                          </div>
                        )}
                      </div>
                    </div>
                  </CardContent>
                </Card>
              </ResizablePanel>
            </ResizablePanelGroup>
          </ResizablePanel>

          <ResizableHandle withHandle />

          {/* 右侧 - Storage & Info */}
          <ResizablePanel defaultSize={30} minSize={15}>
            <ResizablePanelGroup direction="vertical">
              {/* Storage */}
              <ResizablePanel defaultSize={50} minSize={15}>
                <Card className="flex h-full min-h-0 flex-col rounded-none border-0 border-b">
                  <CardHeader className="flex-shrink-0 pb-2">
                    <CardTitle className="flex items-center gap-2 text-sm font-medium">
                      <span className="inline-block h-2 w-2 rounded-full bg-orange-500" />
                      Storage
                      <Badge variant="outline" className="ml-auto">
                        {Object.keys(currentStorage).length} slots
                      </Badge>
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="relative flex-1 min-h-0 p-0">
                    <div className="absolute inset-0 overflow-auto">
                      <div className="space-y-1 p-2">
                        {Object.entries(currentStorage).map(([key, value], index) => (
                          <div
                            key={index}
                            className="rounded bg-muted/50 p-2 font-mono text-xs"
                          >
                            <div className="text-muted-foreground truncate">Key: {key}</div>
                            <div className="truncate">Val: {value}</div>
                          </div>
                        ))}
                        {Object.keys(currentStorage).length === 0 && (
                          <div className="py-8 text-center text-sm text-muted-foreground">
                            No storage accessed
                          </div>
                        )}
                      </div>
                    </div>
                  </CardContent>
                </Card>
              </ResizablePanel>

              <ResizableHandle withHandle />

              {/* Frame Info */}
              <ResizablePanel defaultSize={50} minSize={20}>
                <Card className="flex h-full min-h-0 flex-col rounded-none border-0">
                  <CardHeader className="flex-shrink-0 pb-2">
                    <CardTitle className="flex items-center gap-2 text-sm font-medium">
                      <span className="inline-block h-2 w-2 rounded-full bg-yellow-500" />
                      Frame Info
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="relative flex-1 min-h-0 p-0">
                    <div className="absolute inset-0 overflow-auto">
                      <div className="space-y-2 p-2">
                        <div className="rounded border bg-muted/30 p-2 text-xs">
                          <div className="mb-1 flex items-center gap-2">
                            <Badge variant="secondary" className="text-[10px]">
                              Frame #{activeFrameId}
                            </Badge>
                            {activeFrame?.isCreate && (
                              <Badge variant="outline" className="text-[10px]">
                                CREATE
                              </Badge>
                            )}
                          </div>
                          <div className="space-y-1 text-muted-foreground">
                            <div className="font-mono text-[10px] break-all">
                              Address: {activeFrame?.address}
                            </div>
                            <div>
                              Total opcodes: {activeFrame?.opcodes.length}
                            </div>
                            <div>
                              Steps in frame: {activeFrame?.steps.length}
                            </div>
                          </div>
                        </div>
                        
                        <div className="rounded border bg-muted/30 p-2 text-xs">
                          <div className="mb-1 text-muted-foreground">Current Step</div>
                          <div className="space-y-0.5">
                            <div>Global step: {currentStepData?.step_count}</div>
                            <div>PC: {currentStepData?.pc}</div>
                            <div>Opcode: {OPCODE_NAMES[currentStepData?.opcode] || "UNKNOWN"} (0x{currentStepData?.opcode?.toString(16)})</div>
                          </div>
                        </div>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              </ResizablePanel>
            </ResizablePanelGroup>
          </ResizablePanel>
        </ResizablePanelGroup>
      </div>
    </div>
  );
}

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
import { OPCODE_NAMES, OPCODE_INFO, type OpcodeInfo } from "@/lib/opcodes";

// Transaction calldata
const TX_CALLDATA = "0x769c02d50000000000000000000000000000000000000000000000000000000000000001";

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

  // Returndata: extracted from memory using stack[0]=offset, stack[1]=size
  // Only meaningful when opcode is RETURN(0xf3) or REVERT(0xfd)
  const returnData = useMemo(() => {
    const op = currentStepData?.opcode;
    if (op !== 0xf3 && op !== 0xfd) return null;
    const stack = currentStepData?.stack ?? [];
    const memory = currentStepData?.memory ?? [];
    const offset = parseInt(stack[stack.length - 1] ?? "0", 16);
    const size = parseInt(stack[stack.length - 2] ?? "0", 16);
    if (isNaN(offset) || isNaN(size) || size === 0) return null;
    const bytes = memory.slice(offset, offset + size);
    const hex = bytes.map(b => b.toString(16).padStart(2, "0"));
    return {
      offset,
      size,
      raw: "0x" + hex.join(""),
      isRevert: op === 0xfd,
    };
  }, [currentStepData]);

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
          <span className="flex items-center gap-1 text-xs font-mono border rounded px-2 py-0.5 bg-muted/50">
            <span className="text-muted-foreground shrink-0">calldata:</span>
            <span className="text-foreground">{TX_CALLDATA}</span>
          </span>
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
                      <div className="p-2">
                        {/* Byte column position header */}
                        <div className="sticky top-0 z-10 flex items-center gap-2 border-b bg-background px-2 py-1 font-mono text-xs text-muted-foreground mb-0.5">
                          <span className="w-10" />
                          <span className="flex-1 break-all">
                            {Array.from({ length: 32 }, (_, i) => i.toString(16).padStart(2, "0")).join(" ")}
                          </span>
                        </div>
                        <div className="space-y-0.5">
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
                    </div>
                  </CardContent>
                </Card>
              </ResizablePanel>
            </ResizablePanelGroup>
          </ResizablePanel>

          <ResizableHandle withHandle />

          {/* 右侧 - Storage & Opcode 解释 */}
          <ResizablePanel defaultSize={30} minSize={15}>
            <ResizablePanelGroup direction="vertical">
            {/* Storage */}
            <ResizablePanel defaultSize={35} minSize={15}>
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
                          <div className="truncate">Val: {String(value)}</div>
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

            {/* Returndata */}
            <ResizablePanel defaultSize={25} minSize={15}>
              <Card className="flex h-full min-h-0 flex-col rounded-none border-0 border-b">
                <CardHeader className="flex-shrink-0 pb-2">
                  <CardTitle className="flex items-center gap-2 text-sm font-medium">
                    <span className={`inline-block h-2 w-2 rounded-full ${returnData?.isRevert ? "bg-red-500" : "bg-teal-500"}`} />
                    Returndata
                    {returnData && (
                      <Badge variant="outline" className="ml-auto">
                        {returnData.size} bytes
                      </Badge>
                    )}
                  </CardTitle>
                </CardHeader>
                <CardContent className="relative flex-1 min-h-0 p-0">
                  <div className="absolute inset-0 overflow-auto">
                    {!returnData ? (
                      <div className="py-6 text-center text-xs text-muted-foreground">
                        {currentStepData?.opcode === 0xf3 || currentStepData?.opcode === 0xfd
                          ? "size = 0"
                          : "等待 RETURN / REVERT"}
                      </div>
                    ) : (
                      <div className="space-y-2 p-2">
                        <div className="rounded bg-muted/50 p-2 font-mono text-xs leading-relaxed break-all">
                          {returnData.raw}
                        </div>
                        <div className="rounded border border-dashed p-2 font-mono text-[10px] break-all text-muted-foreground">
                          offset={returnData.offset} · size={returnData.size}
                        </div>
                      </div>
                    )}
                  </div>
                </CardContent>
              </Card>
            </ResizablePanel>

            <ResizableHandle withHandle />

            {/* Opcode 解释 */}
            <ResizablePanel defaultSize={40} minSize={20}>
            <Card className="flex h-full min-h-0 flex-col rounded-none border-0">
              <CardHeader className="flex-shrink-0 pb-2">
                <CardTitle className="flex items-center gap-2 text-sm font-medium">
                  <span className="inline-block h-2 w-2 rounded-full bg-yellow-500" />
                  Opcode 解释
                  <Badge variant="outline" className="ml-auto font-mono">
                    0x{currentStepData?.opcode?.toString(16).padStart(2, "0")}
                  </Badge>
                </CardTitle>
              </CardHeader>
              <CardContent className="relative flex-1 min-h-0 p-0">
                <div className="absolute inset-0 overflow-auto">
                  <div className="space-y-3 p-3">
                    {/* Opcode 名称 */}
                    <div className="rounded-lg bg-gradient-to-r from-blue-500/10 to-purple-500/10 p-3">
                      <div className="text-lg font-bold text-foreground">
                        {OPCODE_NAMES[currentStepData?.opcode] || "UNKNOWN"}
                      </div>
                      <div className="mt-1 text-sm text-muted-foreground">
                        {OPCODE_INFO[currentStepData?.opcode]?.description || "未知操作码"}
                      </div>
                    </div>

                    {/* Stack 输入输出 */}
                    {OPCODE_INFO[currentStepData?.opcode] && (
                      <div className="rounded border bg-muted/30 p-3">
                        <div className="mb-2 text-xs font-medium text-muted-foreground">栈操作</div>
                        <div className="space-y-2">
                          {OPCODE_INFO[currentStepData?.opcode].stackInput.length > 0 && (
                            <div className="space-y-1">
                              <div className="text-xs text-red-400 mb-1">输入 (执行前消耗):</div>
                              {OPCODE_INFO[currentStepData?.opcode].stackInput.map((input, i) => {
                                const stackVal = currentStack[currentStack.length - 1 - i];
                                return (
                                  <div key={i} className="flex items-center gap-2 rounded bg-red-500/10 px-2 py-1">
                                    <span className="text-[10px] text-muted-foreground w-12 shrink-0">stack[{i}]</span>
                                    <span className="text-xs font-medium text-red-300 w-16 shrink-0">{input}</span>
                                    <span className="text-[10px] font-mono text-foreground truncate">
                                      {stackVal !== undefined ? formatStackValue(stackVal) : "—"}
                                    </span>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                          {OPCODE_INFO[currentStepData?.opcode].stackOutput.length > 0 && (
                            <div className="space-y-1">
                              <div className="text-xs text-green-400 mb-1">输出 (执行后压栈):</div>
                              {OPCODE_INFO[currentStepData?.opcode].stackOutput.map((output, i) => (
                                <div key={i} className="flex items-center gap-2 rounded bg-green-500/10 px-2 py-1">
                                  <span className="text-[10px] text-muted-foreground w-12 shrink-0">stack[{i}]</span>
                                  <span className="text-xs font-medium text-green-300">{output}</span>
                                </div>
                              ))}
                            </div>
                          )}
                          {OPCODE_INFO[currentStepData?.opcode].stackInput.length === 0 && 
                           OPCODE_INFO[currentStepData?.opcode].stackOutput.length === 0 && (
                            <div className="text-xs text-muted-foreground">无栈操作</div>
                          )}
                        </div>
                      </div>
                    )}

                    {/* Memory 影响 */}
                    {OPCODE_INFO[currentStepData?.opcode]?.memoryEffect && (
                      <div className="rounded border bg-muted/30 p-3">
                        <div className="mb-1 text-xs font-medium text-muted-foreground">内存影响</div>
                        <div className="text-xs">{OPCODE_INFO[currentStepData?.opcode].memoryEffect}</div>
                      </div>
                    )}

                    {/* Storage 影响 */}
                    {OPCODE_INFO[currentStepData?.opcode]?.storageEffect && (
                      <div className="rounded border bg-muted/30 p-3">
                        <div className="mb-1 text-xs font-medium text-muted-foreground">存储影响</div>
                        <div className="text-xs">{OPCODE_INFO[currentStepData?.opcode].storageEffect}</div>
                      </div>
                    )}

                    {/* Gas 消耗 */}
                    <div className="rounded border bg-muted/30 p-3">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-medium text-muted-foreground">Gas 消耗</span>
                        <Badge variant="secondary" className="font-mono">
                          {OPCODE_INFO[currentStepData?.opcode]?.gas || "?"}
                        </Badge>
                      </div>
                    </div>

                    {/* 当前步骤信息 */}
                    <div className="rounded border border-dashed bg-muted/20 p-3">
                      <div className="mb-1 text-xs font-medium text-muted-foreground">当前状态</div>
                      <div className="grid grid-cols-2 gap-2 text-xs">
                        <div>
                          <span className="text-muted-foreground">PC: </span>
                          <span className="font-mono">{currentStepData?.pc}</span>
                        </div>
                        <div>
                          <span className="text-muted-foreground">Step: </span>
                          <span className="font-mono">{currentStepData?.step_count}</span>
                        </div>
                        <div>
                          <span className="text-muted-foreground">Frame: </span>
                          <span className="font-mono">#{activeFrameId}</span>
                        </div>
                        <div>
                          <span className="text-muted-foreground">栈深: </span>
                          <span className="font-mono">{currentStack.length}</span>
                        </div>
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

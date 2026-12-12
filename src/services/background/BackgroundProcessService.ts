// src/services/background/BackgroundProcessService.ts

import { ref, type Ref } from 'vue';

export interface BackgroundProcess {
  id: string;
  name: string;
  type: string;
  status: 'pending' | 'running' | 'paused' | 'completed' | 'error';
  progress?: {
    done: number;
    total: number;
  };
  createdAt: Date;
  updatedAt: Date;
  cancel: () => void;
  pause: () => void;
  resume: () => void;
}

export interface BackgroundProcessOptions {
  id?: string;
  name: string;
  type: string;
  onCancel?: () => void;
  onPause?: () => void;
  onResume?: () => void;
}

class BackgroundProcessService {
  private processes = new Map<string, BackgroundProcess>();
  private abortControllers = new Map<string, AbortController>();

  readonly runningProcesses: Ref<number> = ref(0);
  readonly pausedProcesses: Ref<number> = ref(0);

  registerProcess(options: BackgroundProcessOptions, task: () => Promise<void>): BackgroundProcess {
    const id = options.id || `process-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;

    const abortController = new AbortController();
    this.abortControllers.set(id, abortController);

    let status: 'pending' | 'running' | 'paused' | 'completed' | 'error' = 'pending';
    const progress: BackgroundProcess['progress'] | undefined = undefined;

    const process: BackgroundProcess = {
      id,
      name: options.name,
      type: options.type,
      status,
      progress,
      createdAt: new Date(),
      updatedAt: new Date(),
      cancel: () => {
        abortController.abort();
        this.removeProcess(id);
        options.onCancel?.();
      },
      pause: () => {
        if (status === 'running') {
          status = 'paused';
          this.pausedProcesses.value++;
          this.updateProcess(id, { status });
        }
      },
      resume: () => {
        if (status === 'paused') {
          status = 'running';
          this.pausedProcesses.value--;
          this.updateProcess(id, { status });
        }
      },
    };

    this.processes.set(id, process);

    // Запускаем задачу асинхронно
    task().finally(() => {
      this.removeProcess(id);
    });

    return process;
  }

  getProcess(id: string): BackgroundProcess | null {
    return this.processes.get(id) || null;
  }

  getAllProcesses(): BackgroundProcess[] {
    return Array.from(this.processes.values());
  }

  cancelAll(): void {
    for (const [id, controller] of this.abortControllers.entries()) {
      controller.abort();
      this.removeProcess(id);
    }
  }

  pauseAll(): void {
    for (const process of this.processes.values()) {
      if (process.status === 'running') {
        process.pause();
      }
    }
  }

  resumeAll(): void {
    for (const process of this.processes.values()) {
      if (process.status === 'paused') {
        process.resume();
      }
    }
  }

  updateProcess(id: string, updates: Partial<BackgroundProcess>): void {
    const process = this.processes.get(id);
    if (!process) return;

    Object.assign(process, updates);
    process.updatedAt = new Date();

    // Обновляем счетчики
    if (updates.status === 'running') {
      this.runningProcesses.value++;
    } else if (updates.status === 'paused') {
      this.runningProcesses.value--;
      this.pausedProcesses.value++;
    } else if (updates.status === 'completed' || updates.status === 'error') {
      this.runningProcesses.value--;
      this.pausedProcesses.value--;
    }
  }

  private removeProcess(id: string): void {
    this.processes.delete(id);
    this.abortControllers.delete(id);

    // Обновляем счетчики
    this.runningProcesses.value = Math.max(0, this.runningProcesses.value - 1);
    this.pausedProcesses.value = Math.max(0, this.pausedProcesses.value - 1);
  }
}

export const backgroundProcessService = new BackgroundProcessService();

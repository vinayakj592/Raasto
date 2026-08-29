import type { Item } from '@raasto/shared';

export interface UploadTask {
  id: string;
  file: File;
  name: string;
  size: number;
  groupId: string | null;
  status: 'queued' | 'uploading' | 'done' | 'error';
  progress: number;
  error: string | null;
}

const CONCURRENCY = 3;

function taskId(): string {
  return `u_${Math.random().toString(36).slice(2, 10)}`;
}

export function newGroupId(): string {
  return `g_${Math.random().toString(36).slice(2, 12)}`;
}

export interface UploadQueueEvents {
  onChange: (tasks: UploadTask[]) => void;
  onItem: (item: Item, seq: number) => void;
  onError: (message: string) => void;
}

export class UploadQueue {
  private tasks: UploadTask[] = [];
  private xhrs = new Map<string, XMLHttpRequest>();
  private active = 0;

  constructor(
    private readonly raastoName: string,
    private readonly events: UploadQueueEvents,
  ) {}

  enqueue(files: File[]): void {
    const groupId = files.length > 1 ? newGroupId() : null;
    for (const file of files) {
      this.tasks.push({
        id: taskId(),
        file,
        name: file.name || 'pasted-file',
        size: file.size,
        groupId,
        status: 'queued',
        progress: 0,
        error: null,
      });
    }
    this.emit();
    this.pump();
  }

  retry(id: string): void {
    const task = this.tasks.find((t) => t.id === id);
    if (!task || task.status !== 'error') return;
    task.status = 'queued';
    task.progress = 0;
    task.error = null;
    this.emit();
    this.pump();
  }

  cancel(id: string): void {
    this.xhrs.get(id)?.abort();
    this.remove(id);
  }

  dismiss(id: string): void {
    this.remove(id);
  }

  destroy(): void {
    for (const xhr of this.xhrs.values()) xhr.abort();
    this.xhrs.clear();
    this.tasks = [];
  }

  private remove(id: string): void {
    this.tasks = this.tasks.filter((t) => t.id !== id);
    this.emit();
  }

  private emit(): void {
    this.events.onChange(this.tasks.map((t) => ({ ...t })));
  }

  private pump(): void {
    while (this.active < CONCURRENCY) {
      const next = this.tasks.find((t) => t.status === 'queued');
      if (!next) return;
      this.start(next);
    }
  }

  private start(task: UploadTask): void {
    task.status = 'uploading';
    this.active += 1;
    this.emit();

    const form = new FormData();
    if (task.groupId) form.append('groupId', task.groupId);
    if (task.file.type) form.append('clientMime', task.file.type);
    form.append('file', task.file, task.name);

    // XHR because xhr.upload.onprogress is the only cross-browser upload progress
    const xhr = new XMLHttpRequest();
    this.xhrs.set(task.id, xhr);
    xhr.open('POST', `/api/raastos/${this.raastoName}/items`);
    xhr.responseType = 'json';

    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) {
        task.progress = e.total > 0 ? e.loaded / e.total : 0;
        this.emit();
      }
    };

    const finish = () => {
      this.xhrs.delete(task.id);
      this.active -= 1;
      this.pump();
    };

    xhr.onload = () => {
      finish();
      if (xhr.status >= 200 && xhr.status < 300 && xhr.response?.item) {
        this.remove(task.id);
        this.events.onItem(xhr.response.item as Item, xhr.response.seq as number);
      } else {
        task.status = 'error';
        task.error =
          (xhr.response?.error?.message as string | undefined) ??
          `Upload failed (${xhr.status || 'network error'}).`;
        this.emit();
        this.events.onError(`${task.name}: ${task.error}`);
      }
    };

    xhr.onerror = () => {
      finish();
      task.status = 'error';
      task.error = 'Upload failed — check your connection.';
      this.emit();
      this.events.onError(`${task.name}: ${task.error}`);
    };

    xhr.onabort = () => {
      finish();
    };

    xhr.send(form);
  }
}

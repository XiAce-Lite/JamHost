import fs from "fs";
import path from "path";
import { MemoryStore, type DbShape } from "./memory";

export class FileStore extends MemoryStore {
  constructor(private readonly filePath: string) {
    super();
    this.loadFromDisk();
  }

  private loadFromDisk(): void {
    if (!fs.existsSync(this.filePath)) return;
    const raw = fs.readFileSync(this.filePath, "utf8");
    if (!raw.trim()) return;
    const data = JSON.parse(raw) as DbShape;
    if (!Array.isArray(data.users) || !Array.isArray(data.events)) {
      throw new Error(`データファイルの形式が正しくありません: ${this.filePath}`);
    }
    this.hydrate(data);
  }

  protected async onWrite(): Promise<void> {
    const dir = path.dirname(this.filePath);
    fs.mkdirSync(dir, { recursive: true });
    const tmp = `${this.filePath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.dump(), null, 2));
    fs.renameSync(tmp, this.filePath);
  }
}

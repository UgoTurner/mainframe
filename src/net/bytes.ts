const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

export class ByteWriter {
  private buf = new Uint8Array(256);
  private view = new DataView(this.buf.buffer);
  private len = 0;

  private reserve(n: number): void {
    if (this.len + n <= this.buf.length) return;
    let size = this.buf.length * 2;
    while (size < this.len + n) size *= 2;
    const next = new Uint8Array(size);
    next.set(this.buf.subarray(0, this.len));
    this.buf = next; this.view = new DataView(next.buffer);
  }

  u8(v: number): this {
    this.reserve(1); this.buf[this.len++] = v; return this;
  }

  u16(v: number): this {
    this.reserve(2); this.view.setUint16(this.len, v, true); this.len += 2; return this;
  }

  varuint(v: number): this {
    // Division instead of bit shifts so values above 2^31 stay exact.
    while (v >= 0x80) { this.u8((v % 0x80) | 0x80); v = Math.floor(v / 0x80); }
    return this.u8(v);
  }

  f32(v: number): this {
    this.reserve(4); this.view.setFloat32(this.len, v, true); this.len += 4; return this;
  }

  str(s: string): this {
    const bytes = textEncoder.encode(s);
    this.varuint(bytes.length); this.reserve(bytes.length); this.buf.set(bytes, this.len); this.len += bytes.length;
    return this;
  }

  finish(): Uint8Array {
    return this.buf.slice(0, this.len);
  }
}

export class ByteReader {
  private readonly view: DataView;
  private pos = 0;

  constructor(private readonly data: Uint8Array) {
    this.view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  }

  u8(): number {
    return this.view.getUint8(this.pos++);
  }

  u16(): number {
    const v = this.view.getUint16(this.pos, true); this.pos += 2; return v;
  }

  varuint(): number {
    let v = 0, scale = 1, b: number;
    do { b = this.u8(); v += (b & 0x7f) * scale; scale *= 0x80; } while (b & 0x80);
    return v;
  }

  f32(): number {
    const v = this.view.getFloat32(this.pos, true); this.pos += 4; return v;
  }

  str(): string {
    const n = this.varuint();
    if (this.pos + n > this.data.length) throw new RangeError('string past end of data');
    const s = textDecoder.decode(this.data.subarray(this.pos, this.pos + n)); this.pos += n; return s;
  }
}

/**
 * Minimal protocol-buffers reader (no schema, no code generation). Used for
 * ProPresenter 7 files, whose layout we read by field number.
 */

export type PbValue = number | bigint | Uint8Array;

export class PbMessage {
  readonly fields = new Map<number, PbValue[]>();

  constructor(readonly bytes: Uint8Array) {
    let i = 0;
    const b = bytes;
    const varint = (): bigint => {
      let result = 0n;
      let shift = 0n;
      for (;;) {
        if (i >= b.length) throw new Error('truncated');
        const byte = b[i++]!;
        result |= BigInt(byte & 0x7f) << shift;
        if (!(byte & 0x80)) return result;
        shift += 7n;
        if (shift > 70n) throw new Error('bad varint');
      }
    };
    while (i < b.length) {
      const key = Number(varint());
      const field = key >>> 3;
      const wire = key & 7;
      if (field === 0) throw new Error('bad field');
      let v: PbValue;
      if (wire === 0) {
        const x = varint();
        v = x <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(x) : x;
      } else if (wire === 2) {
        const len = Number(varint());
        if (i + len > b.length) throw new Error('truncated');
        v = b.subarray(i, i + len);
        i += len;
      } else if (wire === 1) {
        if (i + 8 > b.length) throw new Error('truncated');
        v = new DataView(b.buffer, b.byteOffset + i, 8).getFloat64(0, true);
        i += 8;
      } else if (wire === 5) {
        if (i + 4 > b.length) throw new Error('truncated');
        v = new DataView(b.buffer, b.byteOffset + i, 4).getFloat32(0, true);
        i += 4;
      } else throw new Error(`wire type ${wire}`);
      const list = this.fields.get(field);
      if (list) list.push(v);
      else this.fields.set(field, [v]);
    }
  }

  bytesOf(field: number): Uint8Array | undefined {
    const v = this.fields.get(field)?.[0];
    return v instanceof Uint8Array ? v : undefined;
  }

  string(field: number): string {
    const v = this.bytesOf(field);
    return v ? new TextDecoder().decode(v) : '';
  }

  number(field: number): number | undefined {
    const v = this.fields.get(field)?.[0];
    return typeof v === 'number' ? v : typeof v === 'bigint' ? Number(v) : undefined;
  }

  message(field: number): PbMessage | undefined {
    const v = this.bytesOf(field);
    return v ? new PbMessage(v) : undefined;
  }

  messages(field: number): PbMessage[] {
    return (this.fields.get(field) ?? []).filter((v): v is Uint8Array => v instanceof Uint8Array).map((v) => new PbMessage(v));
  }
}

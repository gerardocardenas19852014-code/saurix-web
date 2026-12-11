/**
 * Mandato 91.4.2 — SHA-256 incremental (FIPS 180-4) para huellas de archivos oficiales grandes.
 * `crypto.subtle.digest` exige el archivo completo en memoria; esto procesa el archivo por trozos
 * (File.stream()) y deja en memoria solo el bloque en curso. Verificado contra vectores conocidos
 * en sha256-incremental.spec.ts.
 */
const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
  0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
  0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
  0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

export class Sha256Incremental {
  private readonly h = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
  private readonly bloque = new Uint8Array(64);
  private readonly w = new Uint32Array(64);
  private usados = 0;
  private longitud = 0; // bytes (archivos < 2^53)

  actualizar(datos: Uint8Array): void {
    let i = 0;
    this.longitud += datos.length;
    while (i < datos.length) {
      const n = Math.min(64 - this.usados, datos.length - i);
      this.bloque.set(datos.subarray(i, i + n), this.usados);
      this.usados += n;
      i += n;
      if (this.usados === 64) {
        this.procesar(this.bloque);
        this.usados = 0;
      }
    }
  }

  hex(): string {
    const bits = this.longitud * 8;
    const relleno = new Uint8Array(((this.usados < 56 ? 56 : 120) - this.usados) + 8);
    relleno[0] = 0x80;
    const vista = new DataView(relleno.buffer);
    vista.setUint32(relleno.length - 8, Math.floor(bits / 0x100000000));
    vista.setUint32(relleno.length - 4, bits >>> 0);
    const largo = this.longitud;
    this.actualizar(relleno);
    this.longitud = largo;
    return Array.from(this.h, (x) => x.toString(16).padStart(8, '0')).join('');
  }

  private procesar(b: Uint8Array): void {
    const w = this.w;
    for (let t = 0; t < 16; t++) w[t] = (b[t * 4] << 24) | (b[t * 4 + 1] << 16) | (b[t * 4 + 2] << 8) | b[t * 4 + 3];
    for (let t = 16; t < 64; t++) {
      const s0 = ror(w[t - 15], 7) ^ ror(w[t - 15], 18) ^ (w[t - 15] >>> 3);
      const s1 = ror(w[t - 2], 17) ^ ror(w[t - 2], 19) ^ (w[t - 2] >>> 10);
      w[t] = (w[t - 16] + s0 + w[t - 7] + s1) | 0;
    }
    let [a, b2, c, d, e, f, g, h] = this.h;
    for (let t = 0; t < 64; t++) {
      const t1 = (h + (ror(e, 6) ^ ror(e, 11) ^ ror(e, 25)) + ((e & f) ^ (~e & g)) + K[t] + w[t]) | 0;
      const t2 = ((ror(a, 2) ^ ror(a, 13) ^ ror(a, 22)) + ((a & b2) ^ (a & c) ^ (b2 & c))) | 0;
      h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b2; b2 = a; a = (t1 + t2) | 0;
    }
    this.h[0] += a; this.h[1] += b2; this.h[2] += c; this.h[3] += d;
    this.h[4] += e; this.h[5] += f; this.h[6] += g; this.h[7] += h;
  }
}

function ror(x: number, n: number): number {
  return (x >>> n) | (x << (32 - n));
}

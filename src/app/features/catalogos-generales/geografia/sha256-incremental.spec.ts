import { Sha256Incremental } from './sha256-incremental';

const hex = (texto: string, trozos = 1) => {
  const h = new Sha256Incremental();
  const bytes = new TextEncoder().encode(texto);
  const paso = Math.max(1, Math.ceil(bytes.length / trozos));
  for (let i = 0; i < bytes.length; i += paso) h.actualizar(bytes.subarray(i, i + paso));
  return h.hex();
};

describe('Sha256Incremental (FIPS 180-4)', () => {
  it('cadena vacía', () => {
    expect(hex('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  });
  it('"abc"', () => {
    expect(hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });
  it('vector de 448 bits (dos bloques)', () => {
    expect(hex('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq')).toBe(
      '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1',
    );
  });
  it('mismo resultado procesado en trozos irregulares', () => {
    const texto = 'Saurix '.repeat(1000);
    expect(hex(texto, 7)).toBe(hex(texto, 1));
  });
});

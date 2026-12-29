import { FormControl } from '@angular/forms';
import { telefonoWhatsapp, validarTelefonoMexico } from './catalogo-tienda.component';

/** 91.4.3.12 · H-10: teléfono del pedido en línea. */
describe('validarTelefonoMexico', () => {
  const v = (x: string) => validarTelefonoMexico(new FormControl(x));
  it('rechaza un teléfono de dos dígitos', () => expect(v('12')).toEqual({ telefono: true }));
  it('acepta 10 dígitos con espacios o guiones', () => {
    expect(v('844 123 4567')).toBeNull();
    expect(v('844-123-4567')).toBeNull();
    expect(v('(844) 123 4567')).toBeNull();
  });
  it('acepta el prefijo +52 si el cliente lo escribe, sin exigirlo', () => {
    expect(v('+52 844 123 4567')).toBeNull();
    expect(v('521 844 123 4567')).toBeNull();
  });
  it('rechaza letras y longitudes incorrectas', () => {
    expect(v('844abc4567')).toEqual({ telefono: true });
    expect(v('84412345')).toEqual({ telefono: true });
    expect(v('8441234567890')).toEqual({ telefono: true });
  });
  it('vacío lo resuelve «required»', () => expect(v('')).toBeNull());
});

describe('051 · teléfono del negocio para WhatsApp', () => {
  it('10 dígitos llevan 52; con país se respeta; vacío no abre nada', () => {
    expect(telefonoWhatsapp('844 123 4567')).toBe('528441234567');
    expect(telefonoWhatsapp('+52 1 844 123 4567')).toBe('5218441234567');
    expect(telefonoWhatsapp(null)).toBe('');
  });
});

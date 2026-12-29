import { describe, expect, it } from 'vitest';
import { DatosValidables, validarCliente } from './validacion-cliente';

const base: DatosValidables = { nombre: 'Ana', telefono: '', correo: '', tipo_persona: null, tipo_cliente_id: null, clasificacion_id: null, origen_id: null, responsable_usuario_id: null, es_extranjero: false, rfc: '', razon_social: '', regimen_fiscal_clave: null, uso_cfdi_clave: '', correo_facturacion: '', pais: 'México', codigo_postal: '' };
const ctx = { obligatorios: ['nombre'], licClientes: false, camposDefinidos: [], valoresCampos: {}, esGenerico: false };

describe('023 y 032 — validación del cliente', () => {
  it('sin plazo (nulo) y cero días son válidos y distintos; no obliga datos fiscales en un alta básica', () => { for (const dias_credito of [undefined, null, 0, 30, 3650]) expect(validarCliente({ ...base, dias_credito }, ctx)).toEqual([]); });
  it('rechaza negativos, decimales y más de 3650, y lleva a la pestaña Adicionales', () => { for (const dias_credito of [-1, 1.5, 3651, Number.NaN]) expect(validarCliente({ ...base, dias_credito }, ctx)).toMatchObject([{ pestana: 'adicionales', campo: 'dias_credito' }]); });
});

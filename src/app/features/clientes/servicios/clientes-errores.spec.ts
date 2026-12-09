import { codigoError, esResultadoIncierto, mensajeErrorClientes } from './clientes-errores';

describe('Mandato 91.4 · traducción de errores del esquema clientes', () => {
  it('extrae el código de negocio del mensaje del servidor', () => {
    expect(codigoError({ message: 'RFC_DUPLICADO: ya existe' })).toBe('RFC_DUPLICADO');
    expect(codigoError({ message: 'permission denied for table x' })).toBeNull();
  });

  it('traduce códigos conocidos y agrega detalle solo cuando aporta', () => {
    expect(mensajeErrorClientes({ code: '42501', message: 'SIN_PERMISO: solo un administrador puede inactivar clientes.' })).toBe(
      'Solo un administrador puede realizar esta acción.',
    );
    expect(mensajeErrorClientes({ code: '23502', message: 'CAMPO_OBLIGATORIO: telefono' })).toBe('Falta un dato obligatorio: telefono');
  });

  it('no inventa motivos: un código desconocido muestra el texto del servidor', () => {
    expect(mensajeErrorClientes({ message: 'OTRA_COSA: detalle' })).toBe('OTRA_COSA: detalle');
  });

  it('esquema no expuesto / función inexistente → mensaje claro', () => {
    expect(mensajeErrorClientes({ code: 'PGRST106', message: 'The schema must be one of…' })).toContain('todavía no tiene habilitadas');
  });

  it('violación de unicidad sin código de negocio', () => {
    expect(mensajeErrorClientes({ code: '23505', message: 'duplicate key value violates unique constraint' })).toContain('Ya existe');
  });

  it('principal simultáneo (índice único) → mensaje específico', () => {
    expect(mensajeErrorClientes({ code: '23505', message: 'duplicate key value violates unique constraint "cliente_domicilio_principal_uk"' })).toContain('principal');
  });

  it('red caída = resultado incierto (se reintenta con la MISMA clave de operación)', () => {
    expect(esResultadoIncierto(new TypeError('Failed to fetch'))).toBe(true);
    expect(esResultadoIncierto({ message: 'RFC_INVALIDO' })).toBe(false);
  });

  it('91.4.1 · conflicto de concurrencia y aplicación desactualizada → mensajes comprensibles', () => {
    expect(mensajeErrorClientes({ message: 'CONFLICTO_CONCURRENCIA' })).toContain('Otro usuario modificó');
    expect(mensajeErrorClientes({ code: '42501', message: 'APLICACION_DESACTUALIZADA: esta versión…' })).toContain('Recarga la página');
  });
});

/** Estabilización 004 — catálogos fiscales del SAT (c_RegimenFiscal y c_UsoCFDI, scripts 182 y 184). Globales; los administra
 *  Catálogos generales › Fiscales y los consultan Clientes y Ventas. */
export interface RegimenFiscalOpcion {
  clave: string;
  nombre: string;
  activo: boolean;
  aplica_fisica?: boolean;
  aplica_moral?: boolean;
  vigencia_inicio?: string | null;
  vigencia_fin?: string | null;
}

export interface UsoCfdiOpcion {
  clave: string;
  descripcion: string;
  aplica_fisica: boolean;
  aplica_moral: boolean;
  regimenes_receptor?: string[] | null;
  vigencia_inicio?: string | null;
  vigencia_fin?: string | null;
}

/** Advertencias fiscales del servidor (nunca bloquean, D-15) en palabras del usuario. */
export const ADVERTENCIAS_FISCALES: Record<string, string> = {
  RFC_EXTRANJERO_NO_GENERICO: 'Los clientes extranjeros suelen usar el RFC genérico XEXX010101000.',
  ID_FISCAL_EXTRANJERO_AUSENTE: 'Falta la identificación fiscal extranjera.',
  ID_FISCAL_EXTRANJERO_EN_CLIENTE_NACIONAL: 'Se capturó una identificación fiscal extranjera en un cliente nacional.',
  ID_FISCAL_EXTRANJERO_DUPLICADO: 'Otro cliente tiene la misma identificación fiscal extranjera.',
  REGIMEN_NO_APLICA_TIPO_PERSONA: 'El régimen fiscal no corresponde al tipo de persona según el SAT.',
  USO_CFDI_NO_COMPATIBLE: 'El uso de CFDI no es compatible con el régimen fiscal o el tipo de persona según el SAT.',
};

export const COLUMNAS_REGIMEN = 'clave,nombre,activo,aplica_fisica,aplica_moral,vigencia_inicio,vigencia_fin';
export const COLUMNAS_USO = 'clave,descripcion,aplica_fisica,aplica_moral,regimenes_receptor,vigencia_inicio,vigencia_fin';
export const RUTA_REGIMENES = '/catalogos-generales/regimenes-fiscales';

type Persona = 'fisica' | 'moral' | null | undefined | '';
interface Aplicable { aplica_fisica?: boolean; aplica_moral?: boolean; vigencia_inicio?: string | null; vigencia_fin?: string | null }

const aplicaPersona = (x: Aplicable, tp: Persona) => !tp || (x.aplica_fisica === undefined && x.aplica_moral === undefined) || (tp === 'fisica' ? !!x.aplica_fisica : !!x.aplica_moral);
const vigente = (x: Aplicable, hoy: string) => (!x.vigencia_inicio || x.vigencia_inicio <= hoy) && (!x.vigencia_fin || x.vigencia_fin >= hoy);

/** Regímenes que se ofrecen: vigentes y aplicables al tipo de persona. El ya guardado se conserva aunque no aplique. */
export function regimenesAplicables<T extends RegimenFiscalOpcion>(l: T[], tp: Persona, actual: string | null | undefined, hoy: string): T[] {
  return l.filter((r) => r.clave === actual || (vigente(r, hoy) && aplicaPersona(r, tp)));
}

/** Usos de CFDI que el SAT permite para la persona Y el régimen del receptor. El ya guardado se conserva. */
export function usosCompatibles<T extends UsoCfdiOpcion>(l: T[], tp: Persona, regimen: string | null | undefined, actual: string | null | undefined, hoy: string): T[] {
  return l.filter((u) => u.clave === actual || (vigente(u, hoy) && aplicaPersona(u, tp) && (!regimen || !u.regimenes_receptor?.length || u.regimenes_receptor.includes(regimen))));
}

/** true si el uso guardado no es compatible con la persona o el régimen elegidos (para avisar, sin borrarlo). */
export function usoIncompatible(l: UsoCfdiOpcion[], tp: Persona, regimen: string | null | undefined, actual: string | null | undefined, hoy: string): boolean {
  const u = l.find((x) => x.clave === actual);
  return !!u && !usosCompatibles([u], tp, regimen, null, hoy).length;
}

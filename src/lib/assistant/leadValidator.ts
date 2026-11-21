/**
 * Validación estricta, sanitización y resolución de canal para el Asistente Virtual ElevenLabs.
 * Protocolo: SR-ALINEVA-WHATSAPP-CONSENT-GUARD-02-B
 */

import { AUTHORIZED_INTERESTS, AuthorizedInterest } from "../hubspot/config";
import { SanitizedLeadData } from "../hubspot/types";

export const ASSISTANT_VOICE_CHANNEL = "Chat voz ElevenLabs" as const;
export const ASSISTANT_TEXT_CHANNEL = "Chat texto ElevenLabs" as const;

export type AssistantSourceChannel =
  | typeof ASSISTANT_VOICE_CHANNEL
  | typeof ASSISTANT_TEXT_CHANNEL;

export interface ElevenLabsLeadPayload {
  firstName?: unknown;
  lastName?: unknown;
  company?: unknown;
  email?: unknown;
  phone?: unknown;
  whatsapp?: unknown;
  interest?: unknown;
  needSummary?: unknown;
  consentConfirmed?: unknown;
  whatsappConsentConfirmed?: unknown;
  companyConfirmed?: unknown;
  isTextOnly?: unknown;
}

export interface WhatsAppGuardDecision {
  allowWhatsApp: boolean;
  sanitizedNumber?: string;
  reason: string;
}

export interface AssistantLeadValidationResult {
  ok: boolean;
  errors: Record<string, string>;
  warning?: string;
  warningReason?: string;
  sanitizedData?: SanitizedLeadData;
  sourceChannel?: AssistantSourceChannel;
  isTextOnly?: boolean;
  companyConfirmed?: boolean;
}

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function stripAccents(str: string): string {
  return str.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

function isValidCompletePhoneNumber(phoneStr: string): boolean {
  if (/[*xX?#_]/.test(phoneStr)) return false;
  if (phoneStr.includes("@")) return false;
  if (/(?:https?:\/\/|www\.|\.[a-z]{2,})/i.test(phoneStr)) return false;
  const digits = phoneStr.replace(/\D/g, "");
  return digits.length >= 7 && digits.length <= 15;
}

function normalizePhoneNumber(phoneStr: string): string {
  const digits = phoneStr.replace(/\D/g, "");
  if (digits.length === 12 && digits.startsWith("52")) {
    return digits.slice(2);
  }
  return digits;
}

/**
 * Política de consentimiento específico para WhatsApp (SR-ALINEVA-DEVELOP-QA-HUBSPOT-MAPPING-FIX-12).
 * Únicamente autoriza persistir WhatsApp cuando existe consentimiento específico expreso y verificado.
 * Si no se acredita consentimiento específico, opera en modo fail-closed.
 */
export function canPersistWhatsApp(hasSpecificConsent?: boolean): WhatsAppGuardDecision {
  if (hasSpecificConsent === true) {
    return {
      allowWhatsApp: true,
      reason: "SPECIFIC_CONSENT_VERIFIED",
    };
  }
  return {
    allowWhatsApp: false,
    reason: "AUTHORITATIVE_TRANSCRIPT_UNAVAILABLE",
  };
}

/**
 * Resuelve el canal de origen en HubSpot exclusivamente a partir del booleano
 * `isTextOnly` proveniente de la variable de sistema `system__is_text_only` de ElevenLabs.
 */
export function resolveAssistantSourceChannel(
  isTextOnly: boolean
): AssistantSourceChannel {
  return isTextOnly ? ASSISTANT_TEXT_CHANNEL : ASSISTANT_VOICE_CHANNEL;
}

/**
 * Normaliza el área de interés contra el catálogo oficial de Alineva o equivalencias
 * deterministas inequívocas para "Tecnología y automatización".
 * Protocolo: SR-ALINEVA-DEVELOP-QA-HUBSPOT-MAPPING-FIX-12-B
 */
export function matchAuthorizedInterest(raw: string): AuthorizedInterest | null {
  const normalized = stripAccents(raw.trim().toLowerCase());
  if (!normalized) return null;

  // 1. Coincidencia exacta con el catálogo (insensible a mayúsculas y acentos)
  const exactMatch = AUTHORIZED_INTERESTS.find(
    (item) => stripAccents(item.toLowerCase()) === normalized
  );
  if (exactMatch) {
    return exactMatch;
  }

  // 2. Guardia contextual de negación: descartar frases donde se niegue el concepto tecnológico
  // (ej. "No necesito automatización", "Sin integración de sistemas", "No me interesa automatizar")
  // Salvo cuando se utilice la construcción aditiva afirmativa: "no solo [concepto], también/sino..."
  const TECH_TARGET_PATTERN =
    "(?:automatizacion(?:es)?|automatizar|integracion(?:es)?\\s+de\\s+sistemas|integracion(?:es)?\\s+(?:de\\s+)?crm|microservicios|sistemas\\s+empresariales|apis?)";

  const isAdditiveConstruction = /\bno\s+(?:solo|solamente)\b/i.test(normalized);

  if (!isAdditiveConstruction) {
    const DIRECT_NEGATION_REGEX = new RegExp(
      "(?:\\bsin\\s+(?:(?:la|el|los|las)\\s+)?|(?:\\bno\\s+(?:(?:me|nos|se)\\s+)?(?:necesito|necesitamos|quiero|queremos|busco|buscamos|requiero|requerimos|interesa|interesan|deseo|deseamos)\\s+(?:(?:la|el|los|las|de)\\s+)?)|\\bno\\s+(?:(?:la|el|los|las)\\s+)?)" +
        TECH_TARGET_PATTERN +
        "\\b",
      "i"
    );

    if (DIRECT_NEGATION_REGEX.test(normalized)) {
      return null;
    }
  }

  // 3. Equivalencias deterministas e inequívocas para "Tecnología y automatización"
  // Conceptos: automatización, integración de sistemas, integración de CRM, APIs,
  // microservicios, automatización de procesos, sistemas empresariales.
  const TECH_AUTO_KEYWORDS = [
    "automatizacion",
    "integracion de sistemas",
    "integracion de crm",
    "integracion crm",
    "automatizacion de procesos",
    "sistemas empresariales",
    "microservicios",
  ];

  const matchesTechAuto =
    TECH_AUTO_KEYWORDS.some((term) => normalized.includes(term)) ||
    /\bapis?\b/.test(normalized);

  if (matchesTechAuto) {
    return "Tecnología y automatización";
  }

  return null;
}

function validatePhoneValue(
  rawValue: unknown,
  fieldLabel: string
): { value?: string; error?: string } {
  if (rawValue === undefined || rawValue === null || rawValue === "") {
    return {};
  }
  if (typeof rawValue !== "string") {
    return { error: `El campo ${fieldLabel} debe ser una cadena de texto.` };
  }
  const trimmed = rawValue.trim();
  if (!trimmed) {
    return {};
  }
  if (trimmed.length > 30) {
    return { error: `El campo ${fieldLabel} no puede exceder 30 caracteres.` };
  }
  if (trimmed.includes("@")) {
    return { error: `El campo ${fieldLabel} debe ser un número telefónico válido.` };
  }
  if (/(?:https?:\/\/|www\.|\.[a-z]{2,})/i.test(trimmed)) {
    return { error: `El campo ${fieldLabel} no puede contener enlaces web.` };
  }
  return { value: trimmed };
}

export function validateAssistantLeadPayload(
  body: unknown
): AssistantLeadValidationResult {
  const errors: Record<string, string> = {};

  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return {
      ok: false,
      errors: { payload: "El cuerpo de la solicitud debe ser un objeto JSON válido." },
    };
  }

  const raw = body as ElevenLabsLeadPayload;

  // 1. Campos obligatorios textuales
  const firstName =
    typeof raw.firstName === "string" ? raw.firstName.trim() : "";
  if (!firstName) {
    errors.firstName = "El nombre (firstName) es obligatorio.";
  } else if (firstName.length > 120) {
    errors.firstName = "El nombre no puede exceder 120 caracteres.";
  }

  const lastName = typeof raw.lastName === "string" ? raw.lastName.trim() : "";
  if (!lastName) {
    errors.lastName = "Los apellidos (lastName) son obligatorios.";
  } else if (lastName.length > 120) {
    errors.lastName = "Los apellidos no pueden exceder 120 caracteres.";
  }

  const company = typeof raw.company === "string" ? raw.company.trim() : "";
  if (!company) {
    errors.company = "La empresa (company) es obligatoria.";
  } else if (company.length > 120) {
    errors.company = "La empresa no puede exceder 120 caracteres.";
  }

  const rawInterest =
    typeof raw.interest === "string" ? raw.interest.trim() : "";
  if (!rawInterest) {
    errors.interest = "El área de interés (interest) es obligatoria.";
  } else if (rawInterest.length > 120) {
    errors.interest = "El área de interés no puede exceder 120 caracteres.";
  }

  const needSummary =
    typeof raw.needSummary === "string" ? raw.needSummary.trim() : "";
  if (!needSummary) {
    errors.needSummary = "El resumen de necesidad (needSummary) es obligatorio.";
  } else if (needSummary.length > 2000) {
    errors.needSummary = "El resumen de necesidad no puede exceder 2000 caracteres.";
  }

  // 2. Confirmación obligatoria y explícita del nombre de la empresa (SR-ALINEVA-DEVELOP-QA-COMPANY-CONFIRMATION-FIX-14)
  // Fail-closed estricto: debe ser exactamente boolean true tras haber repetido y confirmado el nombre.
  if (raw.companyConfirmed !== true) {
    errors.companyConfirmed =
      "COMPANY_NOT_CONFIRMED: Se requiere confirmación expresa del nombre de la empresa por parte del usuario (companyConfirmed: true).";
  }

  // 3. Consentimiento expreso obligatorio (estrictamente boolean true)
  if (raw.consentConfirmed !== true) {
    errors.consentConfirmed =
      "Se requiere confirmación expresa del usuario (consentConfirmed: true).";
  }

  // 4. Indicador de modalidad obligatorio (estrictamente boolean)
  if (typeof raw.isTextOnly !== "boolean") {
    errors.isTextOnly =
      "El parámetro isTextOnly es obligatorio y debe ser un valor booleano.";
  }

  // 4. Medios de contacto: email y phone
  let sanitizedEmail = "";
  if (raw.email !== undefined && raw.email !== null && raw.email !== "") {
    if (typeof raw.email !== "string") {
      errors.email = "El correo electrónico debe ser una cadena de texto.";
    } else {
      const trimmedEmail = raw.email.trim().toLowerCase();
      if (trimmedEmail.length > 120) {
        errors.email = "El correo electrónico no puede exceder 120 caracteres.";
      } else if (!EMAIL_REGEX.test(trimmedEmail)) {
        errors.email = "El correo electrónico no tiene un formato válido.";
      } else {
        sanitizedEmail = trimmedEmail;
      }
    }
  }

  const phoneCheck = validatePhoneValue(raw.phone, "phone");
  if (phoneCheck.error) {
    errors.phone = phoneCheck.error;
  }

  // 5. Política de consentimiento específico para WhatsApp (SR-ALINEVA-DEVELOP-QA-HUBSPOT-MAPPING-FIX-12)
  // Persistir la propiedad de WhatsApp únicamente cuando:
  // phone válido AND whatsapp válido AND normalize(phone) === normalize(whatsapp)
  // AND consentConfirmed === true AND whatsappConsentConfirmed === true
  let warning: string | undefined = undefined;
  let warningReason: string | undefined = undefined;
  let persistedMobilePhone: string | undefined = undefined;

  const rawWhatsappStr =
    raw.whatsapp !== undefined && raw.whatsapp !== null
      ? String(raw.whatsapp).trim()
      : "";

  if (rawWhatsappStr !== "") {
    const isSpecificWhatsAppConsent = raw.whatsappConsentConfirmed === true;
    const isGeneralConsent = raw.consentConfirmed === true;
    const isPhoneValid = Boolean(
      phoneCheck.value && isValidCompletePhoneNumber(phoneCheck.value)
    );
    const isWhatsAppValid = isValidCompletePhoneNumber(rawWhatsappStr);
    const numbersMatch = Boolean(
      isPhoneValid &&
      isWhatsAppValid &&
      normalizePhoneNumber(phoneCheck.value!) === normalizePhoneNumber(rawWhatsappStr)
    );

    if (
      isPhoneValid &&
      isWhatsAppValid &&
      numbersMatch &&
      isGeneralConsent &&
      isSpecificWhatsAppConsent
    ) {
      persistedMobilePhone = phoneCheck.value;
      canPersistWhatsApp(true);
    } else {
      const decision = canPersistWhatsApp(false);
      warning = "WHATSAPP_CONSENT_NOT_VERIFIED";
      warningReason = decision.reason;
      persistedMobilePhone = undefined;
    }
  }

  // 6. Validación de canales de contacto autorizados verificables
  // Se requiere al menos un medio autorizado verificable (correo electrónico o teléfono tradicional).
  if (!sanitizedEmail && !phoneCheck.value) {
    errors.contactChannel =
      "Se requiere al menos un medio de contacto autorizado verificable (correo electrónico o teléfono). WhatsApp permanece deshabilitado temporalmente hasta contar con consentimiento verificable.";
  }

  // Si no hay correo, generar identificador seguro a partir del teléfono primario verificado
  let effectiveEmail = sanitizedEmail;
  if (!effectiveEmail && phoneCheck.value) {
    const digitsOnly = phoneCheck.value.replace(/\D/g, "");
    if (digitsOnly.length < 7) {
      errors.contactChannel =
        "El número telefónico proporcionado debe contener al menos 7 dígitos cuando no se proporciona correo electrónico.";
    } else {
      effectiveEmail = `contacto-${digitsOnly}@contacto.alineva.com.mx`;
    }
  }

  if (Object.keys(errors).length > 0) {
    return { ok: false, errors };
  }

  const isTextOnly = raw.isTextOnly as boolean;
  const sourceChannel = resolveAssistantSourceChannel(isTextOnly);
  const matchedInterest = matchAuthorizedInterest(rawInterest);
  const canonicalInterest =
    matchedInterest ?? "No estoy seguro / Quiero platicarlo";

  const isExactCatalogOption = AUTHORIZED_INTERESTS.some(
    (item) => item.toLowerCase() === rawInterest.trim().toLowerCase()
  );
  const interactionHeader = `[Interacción: ${sourceChannel}]`;
  const interestNote =
    !isExactCatalogOption ? `\n[Interés expresado: ${rawInterest}]` : "";
  const formattedMessage = `${interactionHeader}${interestNote}\n${needSummary}`.slice(
    0,
    2500
  );

  return {
    ok: true,
    errors: {},
    warning,
    warningReason,
    isTextOnly,
    companyConfirmed: true,
    sourceChannel,
    sanitizedData: {
      firstName: firstName.slice(0, 120),
      lastName: lastName.slice(0, 120),
      company: company.slice(0, 120),
      email: effectiveEmail.slice(0, 120),
      phone: phoneCheck.value,
      mobilePhone: persistedMobilePhone,
      interest: canonicalInterest,
      message: formattedMessage,
      privacyConsent: true,
      sourceChannel,
    },
  };
}

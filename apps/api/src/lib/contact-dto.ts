import { formatContactPhoneDisplay, formatPhoneExtension } from "@triboon/shared";
import type { contacts } from "../db/schema";

export type ContactRow = Pick<
  typeof contacts.$inferSelect,
  "id" | "name" | "role" | "channel" | "phone" | "phoneRaw" | "phoneExtension" | "attnName"
>;

export function contactToDto(ct: ContactRow) {
  return {
    id: ct.id,
    name: ct.name,
    role: ct.role,
    channel: ct.channel,
    phone: ct.phone,
    phoneDisplay: ct.phone ? formatContactPhoneDisplay({ phone: ct.phone, phoneExtension: ct.phoneExtension }) : null,
    phoneRaw: ct.phoneRaw,
    phoneExtension: ct.phoneExtension,
    phoneExtensionDisplay: ct.phoneExtension ? formatPhoneExtension(ct.phoneExtension) : null,
    attnName: ct.attnName,
  };
}

export function contactDupKey(phone: string, extension: string | null) {
  return `${phone}|${extension ?? ""}`;
}
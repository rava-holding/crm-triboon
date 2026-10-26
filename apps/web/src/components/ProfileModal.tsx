import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useQueryClient } from "@tanstack/react-query";
import { Camera, Loader2, Trash2 } from "lucide-react";
import { ROLE_LABELS } from "@triboon/shared";
import { api, ApiError, uploadFile } from "../lib/api";
import { useMe } from "../lib/auth";
import { useApp } from "../lib/store";
import { Avatar, Modal, useAvatarMap } from "./ui";

/** مربع‌کردن و کوچک‌کردن عکس در مرورگر (۳۲۰ پیکسل) تا حجم آپلود چند ده کیلوبایت باشد. */
async function squarePhoto(file: File): Promise<Blob> {
  const bmp = await createImageBitmap(file);
  const side = Math.min(bmp.width, bmp.height);
  const out = Math.min(320, side);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = out;
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, out, out);
  return await new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error("پردازش عکس ممکن نشد"))), "image/jpeg", 0.88));
}

export function ProfileModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const me = useMe();
  const qc = useQueryClient();
  const { toast } = useApp();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const has = useAvatarMap().has(me.name.trim());

  const upload = async (file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) { toast("فقط فایل عکس انتخاب کنید", "danger"); return; }
    setBusy(true);
    try {
      await uploadFile("/avatars/me", await squarePhoto(file), "PUT");
      await qc.invalidateQueries({ queryKey: ["avatars"] });
      toast("عکس پروفایل ذخیره شد", "success");
    } catch (e) { toast(e instanceof ApiError ? e.message : "ذخیرهٔ عکس انجام نشد", "danger"); }
    finally { setBusy(false); if (input.current) input.current.value = ""; }
  };
  const remove = async () => {
    setBusy(true);
    try { await api("/avatars/me", { method: "DELETE" }); await qc.invalidateQueries({ queryKey: ["avatars"] }); toast("عکس پروفایل حذف شد", "success"); }
    catch (e) { toast(e instanceof ApiError ? e.message : "حذف نشد", "danger"); }
    finally { setBusy(false); }
  };

  // سایدبار backdrop-filter دارد و position:fixed داخلش به خود سایدبار می‌چسبد؛ پس مودال را به body می‌بریم
  return createPortal(
    <Modal open={open} onClose={onClose}>
      <div className="p-6 text-center">
        <h3 className="mb-5 text-[16px] font-black text-navy-deep">پروفایل من</h3>
        <div className="relative mx-auto w-fit">
          <Avatar name={me.name} color="#c8193f" size={112} />
          <button type="button" onClick={() => input.current?.click()} disabled={busy} aria-label="تغییر عکس"
            className="absolute -bottom-1 -left-1 grid size-10 place-items-center rounded-full border-2 border-panel bg-vio text-white shadow-md transition hover:brightness-110 disabled:opacity-60">
            {busy ? <Loader2 size={17} className="animate-spin" /> : <Camera size={17} />}
          </button>
        </div>
        <p className="mt-4 text-[15px] font-black text-navy-deep">{me.name}</p>
        <p className="text-[11.5px] font-bold text-mist">{ROLE_LABELS[me.role]} · <span dir="ltr">{me.username}</span></p>
        <input ref={input} type="file" accept="image/*" hidden onChange={(e) => void upload(e.target.files?.[0])} />
        <div className="mt-5 flex justify-center gap-2">
          <button type="button" onClick={() => input.current?.click()} disabled={busy} className="btn-triboon px-5 py-2.5 text-[12.5px] disabled:opacity-60"><Camera size={14} /> {has ? "تغییر عکس" : "انتخاب عکس"}</button>
          {has && <button type="button" onClick={() => void remove()} disabled={busy} className="btn-ghost px-4 py-2.5 text-[12.5px] text-rose-soft"><Trash2 size={14} /> حذف</button>}
        </div>
        <p className="mt-3 text-[10.5px] font-bold text-mist">هر عکسی را انتخاب کنید؛ خودکار مربعی و کوچک می‌شود.</p>
      </div>
    </Modal>,
    document.body,
  );
}

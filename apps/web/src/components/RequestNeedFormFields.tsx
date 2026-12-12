import { ChevronDown, FileText, Package, ShoppingBag } from "lucide-react";
import { useState, type ReactNode } from "react";
import {
  PRIORITIES, PRIORITY_LABELS, REQUEST_KINDS, REQUEST_KIND_LABELS, tehranIsoDate,
  type Priority, type Purpose, type PurposeDto, type RequestKind,
} from "@triboon/shared";
import { MIN_SUGGEST_TITLE, type useRequestCatalogSuggest } from "../lib/use-request-catalog-suggest";
import { ProductCategoryPick, ProductPicker, type ProductLite } from "./CatalogParts";
import { CategoryTreePicker, type CategoryFlat } from "./CategoryTreePicker";
import { CategoryProposalCard, PickSourceBadge, ProductProposalCard, RequestSuggestStatus } from "./RequestSuggestPanel";
import { ChipChoice, Combobox, Field, MoneyInput } from "./ui";
import { JalaliDateInput } from "./JalaliDateInput";
import { FilePicker, LinksEditor, PendingFiles, type LinkItem } from "./RequestExtras";
import type { ApiError } from "../lib/api";

type SuggestCtl = ReturnType<typeof useRequestCatalogSuggest>;

function FormSection({ title, subtitle, icon, children }: { title: string; subtitle?: string; icon?: ReactNode; children: ReactNode }) {
  return (
    <section className="rounded-2xl border border-navy/10 bg-surface/25 p-3.5 sm:p-4">
      <div className="mb-3 flex items-start gap-2.5">
        {icon ? <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-panel text-mint-deep">{icon}</span> : null}
        <div className="min-w-0">
          <h4 className="text-[12.5px] font-black text-navy-deep">{title}</h4>
          {subtitle ? <p className="mt-0.5 text-[10.5px] font-bold leading-5 text-mist">{subtitle}</p> : null}
        </div>
      </div>
      {children}
    </section>
  );
}

function CollapsibleExtras({ children, defaultOpen = false }: { children: ReactNode; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="rounded-2xl border border-dashed border-navy/15 bg-surface/15">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open}
        className="flex w-full items-center justify-between gap-2 px-3.5 py-3 text-start sm:px-4">
        <span>
          <span className="block text-[12px] font-black text-navy-deep">اطلاعات تکمیلی</span>
          <span className="mt-0.5 block text-[10.5px] font-bold text-mist">هدف، لینک نمونه و پیوست — اختیاری</span>
        </span>
        <ChevronDown size={16} className={`shrink-0 text-mist transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && <div className="space-y-3.5 border-t border-navy/8 px-3.5 pb-3.5 pt-3 sm:px-4 sm:pb-4">{children}</div>}
    </div>
  );
}

const MAIN_PURPOSES = ["internal_need", "revenue", "personal"];

export function RequestNeedFormFields({
  mode,
  ops,
  title,
  titleError,
  kind,
  priority,
  picked,
  categoryId,
  categories,
  qty,
  value,
  dueDate,
  description,
  links,
  files,
  orgId,
  orgOptions,
  onOrgChange,
  onCreateOrg,
  purpose,
  purposes,
  newPurpose,
  setNewPurpose,
  onAddPurpose,
  onPurposePick,
  suggestCtl,
  onPriorityChange,
  onPickProducts,
  onQtyChange,
  onValueChange,
  onDueDateChange,
  onDescriptionChange,
  onLinksChange,
  onFilesAdd,
  onFileRemove,
  addProposal,
  attachmentsExtra,
  dupBanner,
  globalError,
  restoredBanner,
}: {
  mode: "create" | "edit";
  ops: boolean;
  title: string;
  titleError?: string;
  kind: RequestKind | "";
  priority: Priority;
  picked: ProductLite[];
  categoryId: string;
  categories: CategoryFlat[];
  qty: string;
  value: string;
  dueDate: string;
  description: string;
  links: LinkItem[];
  files: File[];
  orgId: string;
  orgOptions: { value: string; label: string }[];
  onOrgChange: (v: string) => void;
  onCreateOrg?: (name: string) => Promise<{ value: string; label: string }>;
  purpose?: Purpose;
  purposes?: PurposeDto[];
  newPurpose?: string | null;
  setNewPurpose?: (v: string | null) => void;
  onAddPurpose?: () => void;
  onPurposePick?: (key: Purpose | "") => void;
  suggestCtl: SuggestCtl;
  onPriorityChange: (p: Priority) => void;
  onPickProducts: (list: ProductLite[]) => void;
  onQtyChange: (v: string) => void;
  onValueChange: (v: string) => void;
  onDueDateChange: (v: string) => void;
  onDescriptionChange: (v: string) => void;
  onLinksChange: (links: LinkItem[]) => void;
  onFilesAdd: (f: File[]) => void;
  onFileRemove: (index: number) => void;
  addProposal: { mutate: (p: { name: string; categoryId: number | null }) => void; isPending: boolean };
  attachmentsExtra?: ReactNode;
  dupBanner?: ReactNode;
  globalError?: ApiError | null;
  restoredBanner?: ReactNode;
}) {
  const titleHint = suggestCtl.suggest.isPending
    ? undefined
    : suggestCtl.suggestFailed
      ? undefined
      : suggestCtl.titleReady && suggestCtl.aiNote
        ? "پیشنهاد هوشمند اعمال شد؛ با ویرایش عنوان دوباره پاک می‌شود"
        : title.trim().length > 0 && title.trim().length < MIN_SUGGEST_TITLE
          ? `حداقل ${MIN_SUGGEST_TITLE} حرف برای پیشنهاد خودکار`
          : title.trim().length >= MIN_SUGGEST_TITLE
            ? "با خروج از فیلد پیشنهاد سریع (محلی) اجرا می‌شود؛ برای تحلیل با مدل پنل، «پیشنهاد هوشمند» را بزنید"
            : undefined;

  const dueShortcuts = [["7", "تا یک هفته"], ["14", "تا دو هفته"], ["30", "تا یک ماه"]].map(([n, label]) => ({
    value: n,
    label,
    date: tehranIsoDate(new Date(Date.now() + Number(n) * 86_400_000)),
  }));
  const dueChip = dueShortcuts.find((o) => o.date === dueDate)?.value ?? "";

  const catSource: "ai" | "manual" | null = suggestCtl.acceptedNewCategory
    ? "manual"
    : suggestCtl.categorySource === "ai"
      ? "ai"
      : suggestCtl.categorySource === "manual"
        ? "manual"
        : null;

  return (
    <div className="space-y-4">
      {restoredBanner}
      <FormSection title="نوع و عنوان نیاز" subtitle="نوع نیاز به پیشنهاد هوشمند کمک می‌کند؛ عنوان محور اصلی فرم است.">
        <Field label="نوع نیاز" hint="برای تفکیک کالا، خدمت و …">
          <ChipChoice
            value={kind}
            onChange={(v) => suggestCtl.onKindChange(v as RequestKind | "")}
            ariaLabel="نوع نیاز"
            allowClear
            options={REQUEST_KINDS.map((k) => ({ value: k, label: REQUEST_KIND_LABELS[k] }))}
          />
        </Field>
        <div className="mt-3">
        <Field label="نام کالا یا خدمت" required error={titleError} hint={titleHint}>
          <input
            data-testid="request-form-title"
            value={title}
            onChange={(e) => suggestCtl.onTitleChange(e.target.value)}
            onBlur={suggestCtl.onTitleBlur}
            className="field text-[13px] font-bold"
            placeholder="مثلاً: لیوان یکبارمصرف"
            autoFocus={mode === "create"}
          />
          <RequestSuggestStatus
            titleLen={title.trim().length}
            suggest={suggestCtl.suggest}
            suggestFailed={suggestCtl.suggestFailed}
            failReason={suggestCtl.failReason}
            aiNote={suggestCtl.aiNote}
            titleReady={suggestCtl.titleReady}
            onRetry={() => suggestCtl.runSuggest(false, { force: true, forceAi: true })}
          />
        </Field>
        </div>
        <div className="mt-3">
          <Field label="اولویت">
            <ChipChoice
              value={priority}
              onChange={(v) => onPriorityChange(v as Priority)}
              ariaLabel="اولویت نیاز"
              tone="priority"
              options={PRIORITIES.map((p) => ({ value: p, label: PRIORITY_LABELS[p] }))}
            />
          </Field>
        </div>
      </FormSection>

      <FormSection title="کاتالوگ و دسته‌بندی" subtitle="محصول و دسته به تطابق تأمین‌کننده کمک می‌کند؛ همه اختیاری‌اند." icon={<Package size={16} />}>
        <div className={`grid gap-3 ${ops ? "lg:grid-cols-2" : ""}`}>
          {(ops || picked.length > 0) && (
            <Field label="محصولات" tip="از کاتالوگ انتخاب کنید تا تأمین‌کننده‌های مرتبط دقیق‌تر پیدا شوند." hint="اختیاری · چند محصول" optional>
              {ops ? (
                <>
                  <ProductPicker value={picked} onChange={onPickProducts} />
                  <ProductCategoryPick productId={picked.at(-1)?.id ?? null} />
                </>
              ) : picked.length > 0 ? (
                <ul className="mt-1 space-y-1 rounded-xl border border-navy/8 bg-surface/40 px-3 py-2" data-testid="suggest-picked-products-readonly">
                  {picked.map((p) => (
                    <li key={p.id} className="text-[11.5px] font-bold text-navy-deep">{p.name}</li>
                  ))}
                </ul>
              ) : null}
              {suggestCtl.proposal && ops && (
                <ProductProposalCard
                  name={suggestCtl.propName}
                  onNameChange={suggestCtl.setPropName}
                  categoryName={suggestCtl.proposal.categoryName}
                  onAccept={() => addProposal.mutate({ name: suggestCtl.propName.trim(), categoryId: suggestCtl.proposal!.categoryId })}
                  onDismiss={() => suggestCtl.setProposal(null)}
                  busy={addProposal.isPending}
                />
              )}
            </Field>
          )}
          <Field
            label="دستهٔ نیاز"
            tip="با انتخاب محصول خودکار پر می‌شود."
            hint={suggestCtl.acceptedNewCategory ? `دستهٔ جدید «${suggestCtl.acceptedNewCategory.name}» هنگام ${mode === "create" ? "ثبت" : "ذخیره"} در کاتالوگ ذخیره می‌شود` : "اختیاری"}
            optional
          >
            <div className="mb-1.5 flex flex-wrap items-center gap-2">
              <PickSourceBadge source={catSource} />
            </div>
            <CategoryTreePicker
              categories={categories}
              value={categoryId}
              onChange={suggestCtl.onCategoryChange}
              suggestedCategoryId={suggestCtl.aiSuggestedCategoryId}
              pendingNew={suggestCtl.acceptedNewCategory}
              ariaLabel="دستهٔ نیاز"
            />
            {suggestCtl.categoryProposal && (
              <CategoryProposalCard
                name={suggestCtl.catPropName}
                onNameChange={suggestCtl.setCatPropName}
                parentName={suggestCtl.categoryProposal.parentName}
                uncertain={suggestCtl.categoryProposal.uncertain}
                onAccept={suggestCtl.acceptCategoryProposal}
                onDismiss={() => suggestCtl.setCategoryProposal(null)}
              />
            )}
          </Field>
        </div>
        {picked.length > 0 && (
          <p className="mt-2 text-[10.5px] font-bold leading-5 text-mist">
            عنوان نیاز را دقیق بنویسید؛ کشف با عنوان و سپس نام محصولات جست‌وجو می‌کند.
          </p>
        )}
        {ops && (
          <div className="mt-3">
          <Field label="شرکت درخواست‌دهنده" hint="اختیاری" optional>
            <Combobox
              value={orgId}
              onChange={onOrgChange}
              placeholder="انتخاب یا جست‌وجوی شرکت"
              emptyLabel="— بدون شرکت —"
              createNoun="شرکت"
              ariaLabel="شرکت درخواست‌دهنده"
              options={orgOptions}
              onCreate={onCreateOrg}
            />
          </Field>
          </div>
        )}
      </FormSection>

      <FormSection title="خرید و تحویل" subtitle="مقدار، بودجه و مهلت — برای برآورد و هماهنگی با تأمین‌کننده." icon={<ShoppingBag size={16} />}>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="مقدار / حجم" hint="اختیاری" optional>
            <input value={qty} onChange={(e) => onQtyChange(e.target.value)} className="field" placeholder="مثلاً ۱۲ عدد" />
          </Field>
          <Field label="ارزش برآوردی (تومان)" hint="اختیاری" optional error={globalError?.fields?.estimatedValue}>
            <MoneyInput value={value} onChange={(e) => onValueChange(e.target.value)} onPick={(d) => onValueChange(d)} placeholder="۴۵۰٬۰۰۰٬۰۰۰" />
          </Field>
        </div>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <Field label="مهلت تحویل" hint="اختیاری" optional error={globalError?.fields?.dueDate}>
            <JalaliDateInput value={dueDate} onChange={onDueDateChange} showPeriod={false} />
          </Field>
          <div>
            <span className="mb-1.5 block text-[12px] font-extrabold text-navy">میان‌بر مهلت</span>
            <ChipChoice
              ariaLabel="میان‌بر مهلت تحویل"
              allowClear
              value={dueChip}
              options={dueShortcuts}
              onChange={(v) => onDueDateChange(dueShortcuts.find((o) => o.value === v)?.date ?? "")}
            />
          </div>
        </div>
      </FormSection>

      <FormSection
        title="توضیحات و مشخصات نیاز"
        subtitle="برای جست‌وجو و امتیازدهی کشف مهم است؛ هرچه دقیق‌تر، نتیجهٔ بهتری می‌گیرید."
        icon={<FileText size={16} />}
      >
        <Field
          label="توضیحات و مشخصات"
          tip="برند، مدل، ابعاد، شرایط تحویل و هر جزئیاتی که به تطابق تأمین‌کننده کمک می‌کند."
          hint="برای موتور کشف بسیار مؤثر است"
          optional
          error={globalError?.fields?.description}
        >
          <textarea
            data-testid="request-form-description"
            value={description}
            onChange={(e) => onDescriptionChange(e.target.value)}
            rows={4}
            maxLength={4000}
            className="field min-h-[6.5rem] resize-y text-[12.5px] leading-7"
            placeholder="مثلاً: برند مدنظر، تعداد رنگ، استاندارد بسته‌بندی، محدودیت زمانی تحویل"
          />
        </Field>
      </FormSection>

      <CollapsibleExtras>
        {mode === "create" && purposes && onPurposePick && setNewPurpose && onAddPurpose && (
          <Field label="هدف" hint="اختیاری" optional>
            {(() => {
              const all = purposes;
              const main = all.filter((p) => MAIN_PURPOSES.includes(p.key));
              const extras = all.filter((p) => !MAIN_PURPOSES.includes(p.key));
              const shown = [...main, ...extras.filter((p) => p.key === purpose)];
              const open = newPurpose !== null;
              const chip = (p: PurposeDto, afterPick?: () => void) => (
                <button
                  key={p.key}
                  type="button"
                  role="checkbox"
                  aria-checked={purpose === p.key}
                  onClick={() => { onPurposePick(purpose === p.key ? "" : p.key); afterPick?.(); }}
                  className={`rounded-full border px-3.5 py-1.5 text-[11.5px] font-extrabold transition ${purpose === p.key ? "border-mint bg-mint text-white" : "border-navy/12 bg-panel text-navy/80 hover:text-navy"}`}
                >
                  {p.label}
                </button>
              );
              return (
                <>
                  <div className="flex flex-wrap gap-1.5" role="group" aria-label="هدف نیاز">
                    {shown.map((p) => chip(p))}
                    {(ops || extras.length > 0) && (
                      <button type="button" onClick={() => setNewPurpose(open ? null : "")} aria-expanded={open}
                        className="flex items-center gap-1 rounded-full border border-dashed border-navy/25 px-3 py-1.5 text-[11.5px] font-extrabold text-navy/70 transition hover:text-navy">
                        {ops ? "هدف جدید" : "سایر"}
                      </button>
                    )}
                  </div>
                  {open && (
                    <div className="mt-2 space-y-2 rounded-2xl border border-navy/10 bg-surface/40 p-3">
                      {extras.length > 0 && <div className="flex flex-wrap gap-1.5">{extras.map((p) => chip(p, () => setNewPurpose(null)))}</div>}
                      {ops && (
                        <div className="flex items-center gap-1.5">
                          <input autoFocus value={newPurpose ?? ""} onChange={(e) => setNewPurpose(e.target.value)} maxLength={40} placeholder="نام هدفِ جدید"
                            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void onAddPurpose(); } if (e.key === "Escape") setNewPurpose(null); }}
                            className="field w-44 !py-1.5 text-[11.5px]" />
                          <button type="button" onClick={() => void onAddPurpose()} disabled={(newPurpose ?? "").trim().length < 2} className="btn-triboon px-3 py-1.5 text-[11.5px] disabled:opacity-50">ساخت و انتخاب</button>
                        </div>
                      )}
                    </div>
                  )}
                </>
              );
            })()}
          </Field>
        )}
        <div className="grid items-start gap-4 sm:grid-cols-2">
          <Field label="لینک کالا در سایت نمونه" tip="لینک نمونه از فروشگاه یا سایت مرجع." hint="اختیاری" optional>
            <LinksEditor links={links} onChange={onLinksChange} />
          </Field>
          <Field label={mode === "create" ? "عکس و فایل" : "پیوست‌ها"} hint="اختیاری" optional>
            {attachmentsExtra}
            {mode === "create" && (
              <>
                <FilePicker files={files} onAdd={onFilesAdd} busy={false} />
                <PendingFiles files={files} onRemove={onFileRemove} />
              </>
            )}
          </Field>
        </div>
      </CollapsibleExtras>

      {dupBanner}
      {globalError && <p role="alert" className="rounded-xl bg-rose-soft/10 px-3 py-2 text-[11.5px] font-bold text-rose-deep">{globalError.message}</p>}
    </div>
  );
}
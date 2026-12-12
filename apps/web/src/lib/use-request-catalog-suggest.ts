import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import type { RequestKind } from "@triboon/shared";
import { api, ApiError } from "./api";
import type { ProductLite } from "../components/CatalogParts";

export const MIN_SUGGEST_TITLE = 2;

export type SuggestResult = {
  products: ProductLite[];
  categoryId: number | null;
  categoryName?: string | null;
  reason: string | null;
  uncertain?: boolean;
  proposal?: { name: string; categoryId: number | null; categoryName: string | null } | null;
  categoryProposal?: { name: string; parentId: number | null; parentName: string | null; uncertain?: boolean } | null;
};

type Snapshot = { title: string; kind: RequestKind | ""; seq: number; attempt: number; forceAi: boolean };

export function useRequestCatalogSuggest(opts: {
  title: string;
  setTitle: (v: string) => void;
  kind: RequestKind | "";
  setKind: (v: RequestKind | "") => void;
  categoryId: string;
  setCategoryId: React.Dispatch<React.SetStateAction<string>>;
  picked: ProductLite[];
  setPicked: React.Dispatch<React.SetStateAction<ProductLite[]>>;
  pinCategoryOption: (id: number | null, label: string | null | undefined) => void;
  toast: (msg: string, kind: "success" | "danger" | "info") => void;
  initialProductManual?: boolean;
  initialCategoryManual?: boolean;
}) {
  const {
    title, setTitle, kind, setKind, categoryId: _categoryId, setCategoryId, setPicked,
    pinCategoryOption, toast, initialProductManual = false, initialCategoryManual = false,
  } = opts;

  const [aiNote, setAiNote] = useState<string | null>(null);
  const [proposal, setProposal] = useState<SuggestResult["proposal"]>(null);
  const [categoryProposal, setCategoryProposal] = useState<SuggestResult["categoryProposal"]>(null);
  const [acceptedNewCategory, setAcceptedNewCategory] = useState<{ name: string; parentId: number | null } | null>(null);
  const [propName, setPropName] = useState("");
  const [catPropName, setCatPropName] = useState("");
  const [suggestFailed, setSuggestFailed] = useState(false);
  const [failReason, setFailReason] = useState<string | null>(null);
  const [aiSuggestedCategoryId, setAiSuggestedCategoryId] = useState<number | null>(null);
  const [aiSuggestedProductIds, setAiSuggestedProductIds] = useState<number[]>([]);
  const [categorySource, setCategorySource] = useState<"none" | "ai" | "manual">(initialCategoryManual ? "manual" : "none");

  const qc = useQueryClient();
  const titleAtBlur = useRef("");
  const aiSnapshot = useRef<{ productIds: number[]; categoryId: string } | null>(null);
  const productManual = useRef(initialProductManual);
  const categoryManual = useRef(initialCategoryManual);
  const suggestSeq = useRef(0);
  const lastSuggestedKey = useRef("");
  const titleRef = useRef(title);
  const kindRef = useRef(kind);
  const attemptRef = useRef(0);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const queuedRef = useRef<{ silent: boolean; force: boolean; forceAi: boolean } | null>(null);
  titleRef.current = title;
  kindRef.current = kind;
  useEffect(() => () => { if (debounceRef.current) clearTimeout(debounceRef.current); }, []);

  useEffect(() => { setPropName(proposal?.name ?? ""); }, [proposal]);
  useEffect(() => { setCatPropName(categoryProposal?.name ?? ""); }, [categoryProposal]);

  const clearPendingNewCategory = (notify: boolean) => {
    setAcceptedNewCategory((cur) => {
      if (!cur) return null;
      if (notify) queueMicrotask(() => toast("با تغییر عنوان یا نوع نیاز، دستهٔ جدید تأییدشده لغو شد؛ در صورت نیاز دوباره تأیید کنید", "info"));
      queueMicrotask(() => {
        categoryManual.current = false;
        setCategorySource("none");
      });
      return null;
    });
  };

  const clearAiSuggest = () => {
    const snap = aiSnapshot.current;
    if (snap) {
      const drop = new Set(snap.productIds);
      setPicked((cur) => cur.filter((p) => !drop.has(p.id)));
      setCategoryId((c) => (snap.categoryId && c === snap.categoryId ? "" : c));
      aiSnapshot.current = null;
    }
    setProposal(null);
    setCategoryProposal(null);
    setAiNote(null);
    setSuggestFailed(false);
    setFailReason(null);
    setAiSuggestedCategoryId(null);
    setAiSuggestedProductIds([]);
    if (!categoryManual.current) setCategorySource("none");
  };

  const applySuggest = (r: SuggestResult, silent: boolean) => {
    clearAiSuggest();
    const catalogHit = r.products.length > 0;
    setProposal(catalogHit ? null : (r.proposal ?? null));
    let pendingCatProposal = r.categoryProposal ?? null;
    const addedIds: number[] = [];
    if (!productManual.current) {
      setPicked((cur) => {
        const have = new Set(cur.map((p) => p.id));
        const fresh = r.products.filter((p) => !have.has(p.id));
        addedIds.push(...fresh.map((p) => p.id));
        return fresh.length ? [...cur, ...fresh] : cur;
      });
    }
    let cat = "";
    let autoNewCategory = false;
    const productCatId = r.products.find((p) => p.categoryId != null)?.categoryId ?? null;
    const resolvedCategoryId = r.categoryId ?? productCatId;
    if (!categoryManual.current && resolvedCategoryId != null) {
      cat = String(resolvedCategoryId);
      setCategoryId(cat);
      pinCategoryOption(resolvedCategoryId, r.categoryName ?? r.proposal?.categoryName ?? null);
      pendingCatProposal = null;
    } else if (!categoryManual.current && pendingCatProposal?.name) {
      const name = pendingCatProposal.name.trim();
      if (name.length >= 2) {
        setAcceptedNewCategory({ name, parentId: pendingCatProposal.parentId });
        setCategoryId("");
        autoNewCategory = true;
        pendingCatProposal = null;
      }
    }
    setCategoryProposal(pendingCatProposal);
    aiSnapshot.current = { productIds: productManual.current ? [] : addedIds, categoryId: cat };
    setAiSuggestedProductIds(productManual.current ? [] : addedIds);
    setAiSuggestedCategoryId(cat ? Number(cat) : null);
    if ((cat || autoNewCategory) && !categoryManual.current) setCategorySource("ai");
    const ok = addedIds.length > 0 || !!cat || !!autoNewCategory || !!r.proposal || !!pendingCatProposal;
    if (r.uncertain && !ok) {
      setSuggestFailed(true);
      setFailReason(r.reason ?? "پیشنهاد هوش مصنوعی ناموفق بود");
      setAiNote(r.reason ?? "نتیجهٔ قطعی نیست؛ دستی انتخاب کنید");
      return;
    }
    if (!ok && r.uncertain) {
      setAiNote(r.reason ?? "نتیجهٔ قطعی نیست؛ دستی انتخاب کنید");
      return;
    }
    if (!ok) {
      setAiNote(r.uncertain && r.reason ? r.reason : null);
      if (!silent) toast(r.reason ?? "محصول مناسبی در کاتالوگ پیدا نشد؛ خودتان انتخاب کنید", "info");
      return;
    }
    setSuggestFailed(false);
    setFailReason(null);
    setAiNote(r.reason ?? (catalogHit ? "محصول و دسته از کاتالوگ پر شد" : "پیشنهاد هوش مصنوعی از روی عنوان و نوع نیاز"));
  };

  const suggest = useMutation({
    mutationFn: ({ snapshot }: { silent?: boolean; snapshot: Snapshot }) =>
      api<SuggestResult>("/catalog/suggest", {
        method: "POST",
        body: { title: snapshot.title, kind: snapshot.kind || null, attempt: snapshot.attempt, forceAi: snapshot.forceAi || undefined },
      }),
    onSuccess: (r, { silent, snapshot }) => {
      if (snapshot.seq !== suggestSeq.current) return;
      if (snapshot.title !== titleRef.current.trim() || snapshot.kind !== kindRef.current) return;
      setSuggestFailed(false);
      setFailReason(null);
      if (r.products.length > 0 || r.categoryId != null) void qc.invalidateQueries({ queryKey: ["catalog"] });
      applySuggest(r, !!silent);
    },
    onError: (e, { silent, snapshot }) => {
      if (snapshot.seq !== suggestSeq.current) return;
      if (snapshot.title !== titleRef.current.trim() || snapshot.kind !== kindRef.current) return;
      let msg = e instanceof ApiError ? e.message : "پیشنهاد گرفته نشد";
      if (e instanceof ApiError && (e.body as { code?: string } | undefined)?.code === "ai_not_configured") {
        msg = "هوش مصنوعی در تنظیمات پیکربندی نشده؛ از بخش «هوش مصنوعی» کلید و مدل را تنظیم کنید.";
      } else if (e instanceof ApiError && (e.body as { code?: string } | undefined)?.code === "ai_secret_decrypt") {
        msg = "کلید API با سرور هم‌خوان نیست؛ در تنظیمات › هوش مصنوعی کلید را دوباره ذخیره کنید.";
      }
      setSuggestFailed(true);
      setFailReason(msg);
      setAiNote(msg);
      if (!silent) toast(msg, "danger");
    },
    onSettled: () => {
      const next = queuedRef.current;
      if (!next) return;
      queuedRef.current = null;
      queueMicrotask(() => runSuggest(next.silent, { force: next.force, forceAi: next.forceAi }));
    },
  });

  const titleReady = title.trim().length >= MIN_SUGGEST_TITLE;
  const clearDebounce = () => {
    if (debounceRef.current) { clearTimeout(debounceRef.current); debounceRef.current = null; }
  };
  const runSuggest = (silent: boolean, opts: { force?: boolean; forceAi?: boolean } = {}) => {
    const force = opts.force === true;
    const forceAi = opts.forceAi === true;
    const t = titleRef.current.trim();
    const k = kindRef.current;
    if (t.length < MIN_SUGGEST_TITLE) return;
    if (suggest.isPending) { queuedRef.current = { silent, force, forceAi }; return; }
    if (force) attemptRef.current = Math.min(20, attemptRef.current + 1);
    const key = `${t}\0${k}\0${attemptRef.current}\0${forceAi ? "ai" : "auto"}`;
    if (!force && key === lastSuggestedKey.current && (aiSnapshot.current || categoryProposal || proposal)) return;
    lastSuggestedKey.current = key;
    titleAtBlur.current = t;
    const seq = suggestSeq.current;
    suggest.mutate({ silent, snapshot: { title: t, kind: k, seq, attempt: attemptRef.current, forceAi } });
  };

  const onTitleChange = (v: string) => {
    suggestSeq.current += 1;
    suggest.reset();
    titleRef.current = v;
    setTitle(v);
    if (v.trim() !== titleAtBlur.current.trim()) {
      clearPendingNewCategory(true);
      clearAiSuggest();
      lastSuggestedKey.current = "";
      attemptRef.current = 0;
    }
    clearDebounce();
    if (v.trim().length >= MIN_SUGGEST_TITLE) debounceRef.current = setTimeout(() => { debounceRef.current = null; runSuggest(true, { force: true, forceAi: false }); }, 450);
  };

  const onTitleBlur = () => {
    if (titleRef.current.trim().length < MIN_SUGGEST_TITLE) return;
    if (debounceRef.current) { clearDebounce(); runSuggest(true, { forceAi: false }); }
  };

  const onKindChange = (v: RequestKind | "") => {
    suggestSeq.current += 1;
    kindRef.current = v;
    setKind(v);
    clearDebounce();
    clearPendingNewCategory(true);
    clearAiSuggest();
    lastSuggestedKey.current = "";
    attemptRef.current = 0;
    if (titleRef.current.trim().length >= MIN_SUGGEST_TITLE) runSuggest(true, { force: true, forceAi: false });
  };

  const pickProducts = (list: ProductLite[]) => {
    productManual.current = true;
    aiSnapshot.current = null;
    setPicked(list);
  };

  const onCategoryChange = (v: string) => {
    setCategoryId(v);
    categoryManual.current = !!v;
    if (v) {
      aiSnapshot.current = null;
      setAcceptedNewCategory(null);
      setCategorySource("manual");
      setAiSuggestedCategoryId(null);
    } else {
      categoryManual.current = false;
      setCategorySource("none");
    }
  };

  const acceptCategoryProposal = () => {
    const name = catPropName.trim();
    if (name.length < 2 || !categoryProposal) return;
    categoryManual.current = true;
    setAcceptedNewCategory({ name, parentId: categoryProposal.parentId });
    setCategoryId("");
    setCategoryProposal(null);
    setCategorySource("manual");
    setAiSuggestedCategoryId(null);
    toast("دسته هنگام ذخیرهٔ نیاز در کاتالوگ ثبت می‌شود", "info");
  };

  const resetSuggestState = (productManualInit = false, categoryManualInit = false) => {
    productManual.current = productManualInit;
    categoryManual.current = categoryManualInit;
    suggestSeq.current += 1;
    aiSnapshot.current = null;
    titleAtBlur.current = "";
    lastSuggestedKey.current = "";
    attemptRef.current = 0;
    clearDebounce();
    setFailReason(null);
    setCategorySource(categoryManualInit ? "manual" : "none");
    setAiSuggestedCategoryId(null);
    setAiSuggestedProductIds([]);
    clearPendingNewCategory(false);
    clearAiSuggest();
  };

  return {
    aiNote, proposal, categoryProposal, acceptedNewCategory, propName, setPropName, catPropName, setCatPropName,
    suggestFailed, failReason, titleReady, suggest, runSuggest, onTitleChange, onTitleBlur, onKindChange,
    pickProducts, onCategoryChange, acceptCategoryProposal, resetSuggestState, setProposal, setCategoryProposal,
    aiSuggestedCategoryId, aiSuggestedProductIds, categorySource,
  };
}
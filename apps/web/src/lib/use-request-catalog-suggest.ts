import { useMutation } from "@tanstack/react-query";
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

type Snapshot = { title: string; kind: RequestKind | ""; seq: number };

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
  const [aiSuggestedCategoryId, setAiSuggestedCategoryId] = useState<number | null>(null);
  const [aiSuggestedProductIds, setAiSuggestedProductIds] = useState<number[]>([]);
  const [categorySource, setCategorySource] = useState<"none" | "ai" | "manual">(initialCategoryManual ? "manual" : "none");

  const titleAtBlur = useRef("");
  const aiSnapshot = useRef<{ productIds: number[]; categoryId: string } | null>(null);
  const productManual = useRef(initialProductManual);
  const categoryManual = useRef(initialCategoryManual);
  const suggestSeq = useRef(0);
  const lastSuggestedKey = useRef("");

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
    setAiSuggestedCategoryId(null);
    setAiSuggestedProductIds([]);
    if (!categoryManual.current) setCategorySource("none");
  };

  const applySuggest = (r: SuggestResult, silent: boolean) => {
    clearAiSuggest();
    setProposal(r.proposal ?? null);
    setCategoryProposal(r.categoryProposal ?? null);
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
    if (!categoryManual.current && r.categoryId != null && !r.categoryProposal) {
      cat = String(r.categoryId);
      setCategoryId(cat);
      pinCategoryOption(r.categoryId, r.categoryName ?? r.proposal?.categoryName);
    }
    aiSnapshot.current = { productIds: productManual.current ? [] : addedIds, categoryId: cat };
    setAiSuggestedProductIds(productManual.current ? [] : addedIds);
    setAiSuggestedCategoryId(cat ? Number(cat) : null);
    if (cat && !categoryManual.current) setCategorySource("ai");
    const ok = addedIds.length > 0 || !!cat || !!r.proposal || !!r.categoryProposal;
    if (!ok && r.uncertain) {
      setAiNote(r.reason ?? "نتیجهٔ قطعی نیست؛ دستی انتخاب کنید");
      return;
    }
    if (!ok) {
      setAiNote(r.uncertain && r.reason ? r.reason : null);
      if (!silent) toast(r.reason ?? "محصول مناسبی در کاتالوگ پیدا نشد؛ خودتان انتخاب کنید", "info");
      return;
    }
    setAiNote(r.reason ?? "پیشنهاد هوش مصنوعی از روی عنوان و نوع نیاز");
  };

  const suggest = useMutation({
    mutationFn: ({ snapshot }: { silent?: boolean; snapshot: Snapshot }) =>
      api<SuggestResult>("/catalog/suggest", { method: "POST", body: { title: snapshot.title, kind: snapshot.kind || null } }),
    onSuccess: (r, { silent, snapshot }) => {
      if (snapshot.seq !== suggestSeq.current) return;
      if (snapshot.title !== title.trim() || snapshot.kind !== kind) return;
      setSuggestFailed(false);
      applySuggest(r, !!silent);
    },
    onError: (e, { silent, snapshot }) => {
      if (snapshot.seq !== suggestSeq.current) return;
      if (snapshot.title !== title.trim() || snapshot.kind !== kind) return;
      setSuggestFailed(true);
      if (!silent) toast(e instanceof ApiError ? e.message : "پیشنهاد گرفته نشد", "danger");
    },
  });

  const titleReady = title.trim().length >= MIN_SUGGEST_TITLE;
  const runSuggest = (silent: boolean, force = false) => {
    const t = title.trim();
    if (t.length < MIN_SUGGEST_TITLE || suggest.isPending) return;
    const key = `${t}\0${kind}`;
    if (!force && key === lastSuggestedKey.current && (aiSnapshot.current || categoryProposal || proposal)) return;
    lastSuggestedKey.current = key;
    titleAtBlur.current = title;
    const seq = suggestSeq.current;
    suggest.mutate({ silent, snapshot: { title: t, kind, seq } });
  };

  const onTitleChange = (v: string) => {
    suggestSeq.current += 1;
    setTitle(v);
    if (v.trim() !== titleAtBlur.current.trim()) {
      clearPendingNewCategory(true);
      clearAiSuggest();
      lastSuggestedKey.current = "";
    }
  };

  const onTitleBlur = () => {
    const t = title.trim();
    if (t.length < MIN_SUGGEST_TITLE) return;
    runSuggest(true);
  };

  const onKindChange = (v: RequestKind | "") => {
    suggestSeq.current += 1;
    setKind(v);
    clearPendingNewCategory(true);
    clearAiSuggest();
    lastSuggestedKey.current = "";
    if (title.trim().length >= MIN_SUGGEST_TITLE) queueMicrotask(() => runSuggest(true));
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
    setCategorySource(categoryManualInit ? "manual" : "none");
    setAiSuggestedCategoryId(null);
    setAiSuggestedProductIds([]);
    clearPendingNewCategory(false);
    clearAiSuggest();
  };

  return {
    aiNote, proposal, categoryProposal, acceptedNewCategory, propName, setPropName, catPropName, setCatPropName,
    suggestFailed, titleReady, suggest, runSuggest, onTitleChange, onTitleBlur, onKindChange,
    pickProducts, onCategoryChange, acceptCategoryProposal, resetSuggestState, setProposal, setCategoryProposal,
    aiSuggestedCategoryId, aiSuggestedProductIds, categorySource,
  };
}
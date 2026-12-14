import { useCallback, useEffect, useRef, useState } from "react";
import { Pencil } from "lucide-react";
import FeedbackButton from "../components/FeedbackButton";
import Header from "../components/Header";
import HeroBanner from "../components/HeroBanner";
import { useAuth } from "../context/AuthContext";
import { getCache, setCache } from "../utils/resourceCache";
import { parseJsonSafely } from "../utils/http";
import { MAX_UPLOAD_BYTES, MAX_UPLOAD_MB } from "../utils/uploadLimits";
import { useDebouncedValue } from "../hooks/useDebouncedValue";

// v2: documents now carry a `files` list (original + optional preview PDF).
const CACHE_KEY = "manual-documents-v2";

const DEPARTMENTS = [
  "기획혁신실",
  "미래전략실",
  "안전관리실",
  "경영지원처",
  "도시개발처",
  "공공건축처",
  "보상판매처",
  "주거복지처",
  "대공원건설사업단",
  "U레포츠센터",
  "청렴감사실",
];
const FILTER_CATEGORIES = ["전체", ...DEPARTMENTS];

// Split into two explicit rows of 6 so each row centers on its own content
// instead of trailing off left-aligned under one flex-wrap run.
const CATEGORY_FILTER_ROW_1 = FILTER_CATEGORIES.slice(0, 6);
const CATEGORY_FILTER_ROW_2 = FILTER_CATEGORIES.slice(6);

// Per-department emoji + badge color for the document list rows only — the
// filter buttons above stay uniformly styled. Tailwind's JIT scanner needs
// each class name to appear as a literal substring somewhere in this file,
// so every color's classes are spelled out in full rather than interpolated
// from a `color` variable.
const CATEGORY_BADGE_STYLES = {
  기획혁신실: { emoji: "💡", className: "bg-indigo-50 text-indigo-700" },
  미래전략실: { emoji: "🚀", className: "bg-purple-50 text-purple-700" },
  안전관리실: { emoji: "🛡️", className: "bg-orange-50 text-orange-700" },
  경영지원처: { emoji: "🤝", className: "bg-blue-50 text-blue-700" },
  도시개발처: { emoji: "🏙️", className: "bg-teal-50 text-teal-700" },
  공공건축처: { emoji: "🏗️", className: "bg-amber-50 text-amber-700" },
  보상판매처: { emoji: "💰", className: "bg-green-50 text-green-700" },
  주거복지처: { emoji: "🏠", className: "bg-rose-50 text-rose-700" },
  대공원건설사업단: { emoji: "🌳", className: "bg-lime-50 text-lime-700" },
  U레포츠센터: { emoji: "⚽", className: "bg-sky-50 text-sky-700" },
  청렴감사실: { emoji: "⚖️", className: "bg-slate-100 text-slate-700" },
};

const REVISION_TYPES = ["신설", "개정"];
// Full class names spelled out so Tailwind's scanner picks them up.
const REVISION_BADGE_STYLES = {
  신설: "bg-emerald-100 text-emerald-700",
  개정: "bg-blue-100 text-blue-600",
};
const ALLOWED_EXTENSIONS = ["pdf", "hwp", "hwpx", "docx", "xlsx"];
// Extensions plus MIME types for the file picker: some browsers/OSes filter
// the dialog by MIME type. HWP has two in the wild (the registered
// application/x-hwp and Hancom's application/haansofthwp); HWPX is
// application/hwp+zip. Validation below still goes by extension only —
// browsers often report an empty type for these.
const FILE_INPUT_ACCEPT = [
  ...ALLOWED_EXTENSIONS.map((ext) => `.${ext}`),
  "application/pdf",
  "application/x-hwp",
  "application/haansofthwp",
  "application/hwp+zip",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
].join(",");
const ITEMS_PER_PAGE = 10;

function formatDateDot(iso) {
  const d = new Date(iso);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}.${m}.${day}`;
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error("파일을 읽지 못했습니다."));
    reader.readAsDataURL(file);
  });
}

function extensionOf(filename) {
  return filename?.split(".").pop()?.toLowerCase() ?? "";
}

// A document has an 'original' file (what 다운로드 gives you) and optionally a
// 'preview' PDF. Documents cached before the files list existed only have the
// flat fileUrl/filename, so fall back to that.
function getFiles(doc) {
  if (doc.files) return doc.files;
  return doc.fileUrl ? [{ role: "original", filename: doc.filename, fileUrl: doc.fileUrl }] : [];
}
function getOriginal(doc) {
  const files = getFiles(doc);
  return files.find((f) => f.role === "original") ?? files[0] ?? null;
}
function getPreviewFile(doc) {
  return getFiles(doc).find((f) => f.role === "preview") ?? null;
}
// What the preview panel should show: the preview PDF if there is one,
// otherwise the original when it is itself a PDF; null when nothing is
// previewable (HWP/DOCX/XLSX without a preview PDF).
function getPreviewTarget(doc) {
  const preview = getPreviewFile(doc);
  if (preview) return preview;
  const original = getOriginal(doc);
  return original && extensionOf(original.filename) === "pdf" ? original : null;
}

// Right-hand slide-over that shows a PDF in the browser's built-in viewer.
// Only PDFs get one — HWP/DOCX/XLSX have no browser viewer, so those rows
// keep download as their only action. Closes on the X, a backdrop click or
// Esc. Browsers that can't render PDFs inline (notably Android Chrome) get a
// download prompt instead of a blank frame.
function PdfPreviewPanel({ title, file, onClose }) {
  const [entered, setEntered] = useState(false);
  const canEmbed = navigator.pdfViewerEnabled !== false;

  useEffect(() => {
    const frame = requestAnimationFrame(() => setEntered(true));
    function onKeyDown(e) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [onClose]);

  return (
    <div
      className={`fixed inset-0 z-[60] bg-black/30 transition-opacity duration-200 ${entered ? "opacity-100" : "opacity-0"}`}
      onClick={onClose}
    >
      <aside
        role="dialog"
        aria-label={`${title} 미리보기`}
        onClick={(e) => e.stopPropagation()}
        className={`absolute top-0 right-0 h-full w-full md:w-[min(900px,70vw)] bg-white shadow-2xl flex flex-col transition-transform duration-200 ease-out ${
          entered ? "translate-x-0" : "translate-x-full"
        }`}
      >
        <div className="shrink-0 px-5 py-3 border-b border-outline-variant flex items-center gap-3">
          <span className="material-symbols-outlined text-primary">picture_as_pdf</span>
          <h2 title={title} className="flex-1 min-w-0 font-bold text-on-surface truncate">
            {title}
          </h2>
          <a
            href={`${file.fileUrl}?download=1`}
            className="shrink-0 flex items-center gap-1.5 px-4 py-2 rounded-full bg-primary text-white text-[12px] font-bold hover:opacity-90 active:scale-95 transition-all"
          >
            <span className="material-symbols-outlined text-[16px]">download</span>
            다운로드
          </a>
          <button
            type="button"
            onClick={onClose}
            aria-label="닫기"
            className="shrink-0 w-9 h-9 flex items-center justify-center rounded-full hover:bg-surface-container-low transition-colors"
          >
            <span className="material-symbols-outlined text-on-surface-variant">close</span>
          </button>
        </div>

        <div className="flex-1 min-h-0 relative bg-surface-container-low">
          {canEmbed ? (
            <>
              <p className="absolute inset-0 flex items-center justify-center text-on-surface-variant text-body-md">
                문서를 불러오는 중...
              </p>
              <iframe title={title} src={file.fileUrl} className="relative w-full h-full border-0" />
            </>
          ) : (
            <div className="h-full flex flex-col items-center justify-center gap-4 px-6 text-center">
              <span className="material-symbols-outlined text-[56px] text-on-surface-variant">description</span>
              <p className="text-on-surface-variant">이 브라우저에서는 PDF 미리보기를 지원하지 않습니다.</p>
              <a
                href={`${file.fileUrl}?download=1`}
                className="flex items-center gap-1.5 px-5 py-2.5 rounded-full bg-primary text-white text-[13px] font-bold hover:opacity-90"
              >
                <span className="material-symbols-outlined text-[18px]">download</span>
                다운로드
              </a>
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}

// Shared by both create and edit — in edit mode `initialValues` pre-fills the
// fields and every file is optional (leave a slot empty to keep what's there).
//
// Two file slots: the required 원본 (what 다운로드 gives users) and an optional
// 미리보기용 PDF (what 미리보기 shows) for originals a browser can't display.
// The preview slot is hidden when the original is itself a PDF.
function DocumentFormModal({ mode, initialValues, isSubmitting, onClose, onSubmit }) {
  const [title, setTitle] = useState(initialValues?.title ?? "");
  const [category, setCategory] = useState(initialValues?.category ?? DEPARTMENTS[0]);
  const [revisionDate, setRevisionDate] = useState(initialValues?.revisionDate ?? "");
  const [revisionType, setRevisionType] = useState(initialValues?.revisionType ?? REVISION_TYPES[0]);
  const [file, setFile] = useState(null);
  const [previewFile, setPreviewFile] = useState(null);
  const [removePreview, setRemovePreview] = useState(false);
  const fileInputRef = useRef(null);
  const isEdit = mode === "edit";

  const existingOriginal = initialValues ? getOriginal(initialValues) : null;
  const existingPreview = initialValues ? getPreviewFile(initialValues) : null;
  const originalExt = file ? extensionOf(file.name) : extensionOf(existingOriginal?.filename);
  const showPreviewSlot = originalExt !== "pdf";

  // Shared size/extension check for both slots; clears the input and returns
  // null when the file is rejected.
  function pickFile(e, { pdfOnly }) {
    const selected = e.target.files?.[0];
    if (!selected) return null;
    if (selected.size > MAX_UPLOAD_BYTES) {
      window.alert(
        `${MAX_UPLOAD_MB}MB 이하의 파일만 업로드 가능합니다. (선택한 파일: ${(selected.size / 1024 / 1024).toFixed(1)}MB)`
      );
      e.target.value = "";
      return null;
    }
    const ext = extensionOf(selected.name);
    if (pdfOnly ? ext !== "pdf" : !ALLOWED_EXTENSIONS.includes(ext)) {
      window.alert(pdfOnly ? "미리보기용 파일은 PDF만 올릴 수 있습니다." : "PDF, HWP, HWPX, DOCX, XLSX 파일만 업로드할 수 있습니다.");
      e.target.value = "";
      return null;
    }
    return selected;
  }

  function handleFileChange(e) {
    setFile(pickFile(e, { pdfOnly: false }));
  }

  function handlePreviewChange(e) {
    const selected = pickFile(e, { pdfOnly: true });
    setPreviewFile(selected);
    if (selected) setRemovePreview(false);
  }

  function handleSubmit(e) {
    e.preventDefault();
    if (!title.trim() || !revisionDate) return;
    if (!isEdit && !file) return;
    onSubmit({
      title: title.trim(),
      category,
      file,
      // A PDF original is previewed directly, so a preview file only counts
      // while the original is something else.
      previewFile: showPreviewSlot ? previewFile : null,
      removePreview: showPreviewSlot ? removePreview : false,
      revisionDate,
      revisionType,
    });
  }

  const fileInputClass =
    "w-full text-body-md text-on-surface-variant file:mr-3 file:px-4 file:py-2 file:rounded-full file:border-0 file:bg-primary file:text-white file:font-bold file:text-label-sm file:cursor-pointer";

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 backdrop-blur-sm px-4">
      <div className="w-full max-w-lg max-h-[92vh] flex flex-col bg-white rounded-2xl border-2 border-outline-variant shadow-xl overflow-hidden">
        <div className="shrink-0 px-8 py-6 border-b border-outline-variant flex items-center justify-between">
          <h2 className="text-headline-md font-headline-md text-on-surface flex items-center gap-2">
            <span className="material-symbols-outlined text-primary">{isEdit ? "edit_note" : "upload_file"}</span>
            {isEdit ? "매뉴얼 수정" : "매뉴얼 등록"}
          </h2>
          <button
            onClick={onClose}
            className="w-8 h-8 flex items-center justify-center rounded-full hover:bg-surface-container-low transition-colors"
          >
            <span className="material-symbols-outlined text-on-surface-variant">close</span>
          </button>
        </div>

        <form onSubmit={handleSubmit} className="px-8 py-6 space-y-5 overflow-y-auto">
          <div>
            <label className="text-label-sm font-label-sm text-on-surface-variant mb-2 block">부서</label>
            <div className="flex flex-wrap gap-2">
              {DEPARTMENTS.map((dept) => (
                <button
                  type="button"
                  key={dept}
                  onClick={() => setCategory(dept)}
                  className={
                    dept === category
                      ? "px-3 py-1.5 rounded-full text-[12px] font-bold border-2 border-primary bg-primary/10 text-primary"
                      : "px-3 py-1.5 rounded-full text-[12px] font-bold border-2 border-outline-variant text-on-surface-variant"
                  }
                >
                  {dept}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="text-label-sm font-label-sm text-on-surface-variant mb-2 block" htmlFor="doc-title">
              제목
            </label>
            <input
              id="doc-title"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="매뉴얼 제목을 입력하세요"
              className="w-full bg-surface-container-lowest border border-outline-variant rounded-lg focus:border-primary focus:ring-0 text-body-md px-3 py-2 transition-all"
              required
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="text-label-sm font-label-sm text-on-surface-variant mb-2 block" htmlFor="doc-revision-date">
                신설·개정일
              </label>
              <input
                id="doc-revision-date"
                type="date"
                value={revisionDate}
                onChange={(e) => setRevisionDate(e.target.value)}
                className="w-full bg-surface-container-lowest border border-outline-variant rounded-lg focus:border-primary focus:ring-0 text-body-md px-3 py-2 transition-all"
                required
              />
            </div>
            <div>
              <span className="text-label-sm font-label-sm text-on-surface-variant mb-2 block">구분</span>
              <div className="flex gap-2" role="radiogroup" aria-label="신설 또는 개정">
                {REVISION_TYPES.map((type) => (
                  <button
                    type="button"
                    key={type}
                    role="radio"
                    aria-checked={type === revisionType}
                    onClick={() => setRevisionType(type)}
                    className={
                      type === revisionType
                        ? "flex-1 py-2 rounded-lg text-body-md font-bold border-2 border-primary bg-primary/10 text-primary"
                        : "flex-1 py-2 rounded-lg text-body-md font-bold border-2 border-outline-variant text-on-surface-variant"
                    }
                  >
                    {type}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div>
            <label className="text-label-sm font-label-sm text-on-surface-variant mb-2 block" htmlFor="doc-file">
              원본 파일 (PDF, HWP, HWPX, DOCX, XLSX / 최대 {MAX_UPLOAD_MB}MB)
              {isEdit && <span className="font-normal text-on-surface-variant"> — 비워두면 기존 파일이 유지됩니다</span>}
            </label>
            <input
              id="doc-file"
              ref={fileInputRef}
              type="file"
              accept={FILE_INPUT_ACCEPT}
              onChange={handleFileChange}
              className={fileInputClass}
              required={!isEdit}
            />
            {file ? (
              <p className="text-[12px] text-on-surface-variant mt-2">
                새 파일: {file.name} ({Math.ceil(file.size / 1024)}KB)
              </p>
            ) : (
              isEdit &&
              existingOriginal?.filename && (
                <p className="text-[12px] text-on-surface-variant mt-2">현재 파일: {existingOriginal.filename}</p>
              )
            )}
            {isEdit && file && originalExt === "pdf" && existingPreview && (
              <p className="text-[12px] text-amber-700 mt-1">
                원본을 PDF로 바꾸면 기존 미리보기용 PDF는 삭제됩니다.
              </p>
            )}
          </div>

          {showPreviewSlot && (
            <div>
              <label className="text-label-sm font-label-sm text-on-surface-variant mb-2 block" htmlFor="doc-preview-file">
                미리보기용 PDF (선택 / 최대 {MAX_UPLOAD_MB}MB)
              </label>
              <input
                id="doc-preview-file"
                type="file"
                accept=".pdf,application/pdf"
                onChange={handlePreviewChange}
                className={fileInputClass}
              />
              <p className="text-[12px] text-on-surface-variant mt-2">
                원본이 한글·워드·엑셀일 때, 목록에서 바로 볼 수 있는 PDF를 함께 올릴 수 있습니다.
              </p>
              {previewFile ? (
                <p className="text-[12px] text-on-surface-variant mt-1">
                  새 미리보기: {previewFile.name} ({Math.ceil(previewFile.size / 1024)}KB)
                </p>
              ) : (
                isEdit &&
                existingPreview && (
                  <p className="text-[12px] mt-1 flex items-center gap-2">
                    <span className={removePreview ? "text-error line-through" : "text-on-surface-variant"}>
                      현재 미리보기: {existingPreview.filename}
                    </span>
                    <button
                      type="button"
                      onClick={() => setRemovePreview((v) => !v)}
                      className="font-bold text-primary hover:underline"
                    >
                      {removePreview ? "되돌리기" : "삭제"}
                    </button>
                  </p>
                )
              )}
            </div>
          )}

          <div className="flex justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="px-6 py-2.5 rounded-full border border-outline-variant text-on-surface-variant font-bold text-label-sm hover:bg-surface-container-low transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              취소
            </button>
            <button
              type="submit"
              disabled={isSubmitting || (!isEdit && !file)}
              className="px-6 py-2.5 rounded-full bg-primary text-white font-bold text-label-sm hover:bg-primary/90 active:scale-95 transition-all disabled:opacity-60 disabled:cursor-not-allowed"
            >
              {isSubmitting ? "저장 중..." : isEdit ? "수정" : "등록"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export default function ManualBoard() {
  const { user, token } = useAuth();
  const isAdmin = user?.role === "admin";

  const [documents, setDocumentsState] = useState(() => getCache(CACHE_KEY) ?? []);
  const [isLoading, setIsLoading] = useState(() => !getCache(CACHE_KEY));
  const [loadError, setLoadError] = useState("");
  const [searchTerm, setSearchTerm] = useState("");
  const debouncedSearchTerm = useDebouncedValue(searchTerm, 500);
  const [selectedCategory, setSelectedCategory] = useState("전체");
  const [isUploadModalOpen, setIsUploadModalOpen] = useState(false);
  const [editingDocument, setEditingDocument] = useState(null);
  // { title, file } — the PDF the preview panel is showing.
  const [previewDocument, setPreviewDocument] = useState(null);
  const closePreview = useCallback(() => setPreviewDocument(null), []);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);

  const setDocuments = useCallback((updater) => {
    setDocumentsState((prev) => {
      const next = typeof updater === "function" ? updater(prev) : updater;
      setCache(CACHE_KEY, next);
      return next;
    });
  }, []);

  useEffect(() => {
    if (getCache(CACHE_KEY)) {
      setIsLoading(false);
      return;
    }

    let cancelled = false;

    async function loadDocuments() {
      try {
        const res = await fetch("/api/manual-documents", { headers: { Authorization: `Bearer ${token}` } });
        const data = await parseJsonSafely(res);
        if (!res.ok) throw new Error(data.message || "매뉴얼 목록을 불러오지 못했습니다.");
        if (cancelled) return;
        setDocuments(data.documents);
      } catch (error) {
        if (!cancelled) setLoadError(error.message);
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    }

    loadDocuments();
    return () => {
      cancelled = true;
    };
  }, []);

  const filteredDocuments = documents.filter((doc) => {
    const matchesCategory = selectedCategory === "전체" || doc.category === selectedCategory;
    const query = debouncedSearchTerm.trim().toLowerCase();
    const matchesSearch = !query || doc.title.toLowerCase().includes(query);
    return matchesCategory && matchesSearch;
  });

  const totalPages = Math.max(1, Math.ceil(filteredDocuments.length / ITEMS_PER_PAGE));
  const visibleDocuments = filteredDocuments.slice(
    (currentPage - 1) * ITEMS_PER_PAGE,
    currentPage * ITEMS_PER_PAGE
  );

  // A new search or category changes which documents exist at all, so
  // whatever page the user was on may no longer make sense — always land
  // back on page 1 rather than showing an empty page N.
  useEffect(() => {
    setCurrentPage(1);
  }, [debouncedSearchTerm, selectedCategory]);

  function replaceDocument(updated) {
    setDocuments((prev) => prev.map((d) => (d.id === updated.id ? updated : d)));
  }

  // Each request carries a single file (base64 in JSON; see
  // utils/uploadLimits.js), so the original and the preview PDF are uploaded
  // one after the other. The preview step is the optional one: if it fails the
  // document itself is already saved, and the admin is told to retry via edit.
  async function uploadPreview(documentId, previewFile) {
    const dataUrl = await readFileAsDataUrl(previewFile);
    const res = await fetch(`/api/manual-documents?id=${documentId}&file=preview`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ filename: previewFile.name, dataUrl }),
    });
    const data = await parseJsonSafely(res);
    if (!res.ok) throw new Error(data.message || "미리보기용 PDF 업로드에 실패했습니다.");
    return data.document;
  }

  async function deletePreview(documentId) {
    const res = await fetch(`/api/manual-documents?id=${documentId}&file=preview`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${token}` },
    });
    const data = await parseJsonSafely(res);
    if (!res.ok) throw new Error(data.message || "미리보기용 PDF 삭제에 실패했습니다.");
    return data.document;
  }

  async function handleUpload({ title, category, file, previewFile, revisionDate, revisionType }) {
    setIsSubmitting(true);
    let created;
    try {
      const dataUrl = await readFileAsDataUrl(file);
      const res = await fetch("/api/manual-documents", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ title, category, filename: file.name, dataUrl, revisionDate, revisionType }),
      });
      const data = await parseJsonSafely(res);
      if (!res.ok) throw new Error(data.message || "매뉴얼 등록에 실패했습니다.");
      created = data.document;
      setDocuments((prev) => [created, ...prev]);
    } catch (error) {
      window.alert(error.message);
      setIsSubmitting(false);
      return;
    }

    if (previewFile) {
      try {
        replaceDocument(await uploadPreview(created.id, previewFile));
      } catch (error) {
        window.alert(
          `매뉴얼은 등록되었지만 미리보기용 PDF 업로드에 실패했습니다.\n${error.message}\n목록의 수정 버튼에서 다시 올려 주세요.`
        );
      }
    }
    setIsUploadModalOpen(false);
    setIsSubmitting(false);
  }

  async function handleEditSave({ title, category, file, previewFile, removePreview, revisionDate, revisionType }) {
    setIsSubmitting(true);
    let updated;
    try {
      const body = { title, category, revisionDate, revisionType };
      if (file) {
        body.filename = file.name;
        body.dataUrl = await readFileAsDataUrl(file);
      }
      const res = await fetch(`/api/manual-documents?id=${editingDocument.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify(body),
      });
      const data = await parseJsonSafely(res);
      if (!res.ok) throw new Error(data.message || "매뉴얼 수정에 실패했습니다.");
      updated = data.document;
      replaceDocument(updated);
    } catch (error) {
      window.alert(error.message);
      setIsSubmitting(false);
      return;
    }

    if (previewFile || removePreview) {
      try {
        replaceDocument(previewFile ? await uploadPreview(updated.id, previewFile) : await deletePreview(updated.id));
      } catch (error) {
        window.alert(`수정은 저장되었지만 미리보기용 PDF 처리에 실패했습니다.\n${error.message}\n수정 버튼에서 다시 시도해 주세요.`);
      }
    }
    setEditingDocument(null);
    setIsSubmitting(false);
  }

  async function handleDelete(id, title) {
    if (!window.confirm(`"${title}" 매뉴얼을 삭제하시겠습니까? 삭제된 파일은 복구할 수 없습니다.`)) return;
    try {
      const res = await fetch(`/api/manual-documents?id=${id}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await parseJsonSafely(res);
      if (!res.ok) throw new Error(data.message || "매뉴얼 삭제에 실패했습니다.");
      setDocuments((prev) => prev.filter((d) => d.id !== id));
    } catch (error) {
      window.alert(error.message);
    }
  }

  return (
    <div className="min-h-screen w-full flex flex-col bg-background font-body-md text-on-surface">
      <Header />

      <main className="flex-1 pt-2 pb-24 flex flex-col items-center px-4 md:px-8 lg:px-16 max-w-container_max_width mx-auto w-full">
        {/* Hero Banner */}
        <HeroBanner
          title="내 업무의 모든 것, 필요한 순간 바로 확인"
          lines={[
            "담당 업무별 세부 절차와 처리 방법을 상세히 안내합니다.",
            "내 업무에 딱 맞는 개별 업무매뉴얼을 빠르게 찾아 바로 적용해 보세요.",
          ]}
          imageSrc="/img4.png"
          imageAlt="업무매뉴얼"
          className="mt-4"
        />

        {/* Category filter — two explicit rows (6 + 5) so the second row
            centers on its own 5 items instead of trailing off left-aligned
            under a single flex-wrap run. */}
        <div className="w-full mt-6 max-w-5xl mx-auto flex flex-col items-center gap-2.5 shrink-0">
          <div className="flex flex-wrap justify-center gap-2.5">
            {CATEGORY_FILTER_ROW_1.map((cat) => (
              <button
                key={cat}
                onClick={() => setSelectedCategory(cat)}
                className={
                  cat === selectedCategory
                    ? "px-4 py-2 rounded-full text-label-sm font-bold bg-blue-900 text-white shadow-sm transition-colors"
                    : "px-4 py-2 rounded-full text-label-sm font-bold bg-white text-gray-700 border border-gray-200 shadow-sm hover:bg-gray-50 transition-colors"
                }
              >
                {cat}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap justify-center gap-2.5">
            {CATEGORY_FILTER_ROW_2.map((cat) => (
              <button
                key={cat}
                onClick={() => setSelectedCategory(cat)}
                className={
                  cat === selectedCategory
                    ? "px-4 py-2 rounded-full text-label-sm font-bold bg-blue-900 text-white shadow-sm transition-colors"
                    : "px-4 py-2 rounded-full text-label-sm font-bold bg-white text-gray-700 border border-gray-200 shadow-sm hover:bg-gray-50 transition-colors"
                }
              >
                {cat}
              </button>
            ))}
          </div>
        </div>

        {/* Search — its own full-width row */}
        <div className="w-full mt-4 shrink-0">
          <div className="relative">
            <span className="material-symbols-outlined absolute left-4 top-1/2 -translate-y-1/2 text-on-surface-variant text-[20px]">
              search
            </span>
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="매뉴얼 제목이나 내용을 검색해 보세요."
              className="w-full pl-11 pr-4 py-3 rounded-full border border-gray-200 bg-white shadow-sm focus:border-primary focus:ring-0 text-body-md transition-all"
            />
          </div>
        </div>

        {/* List header — total count on the left (always shown, keeps the
            row from collapsing when the admin-only button on the right is
            hidden), 매뉴얼 등록 button on the right. */}
        <div className="w-full mt-5 mb-3 flex justify-between items-center shrink-0">
          <p className="text-body-md text-on-surface-variant">
            총 매뉴얼 <span className="font-bold text-blue-600">{filteredDocuments.length}</span>건
          </p>
          {isAdmin && (
            <button
              onClick={() => setIsUploadModalOpen(true)}
              className="flex items-center gap-2 px-5 py-2.5 bg-primary text-white rounded-full font-bold text-label-sm hover:opacity-90 active:scale-95 transition-all shadow-sm"
            >
              <span className="material-symbols-outlined text-[18px]">add_circle</span>
              매뉴얼 등록
            </button>
          )}
        </div>

        {/* Document List */}
        <div className="w-full bg-white rounded-2xl border border-outline-variant shadow-sm px-6">
          {isLoading ? (
            <p className="text-center text-on-surface-variant py-10">불러오는 중...</p>
          ) : loadError ? (
            <p className="text-center text-error py-10">{loadError}</p>
          ) : filteredDocuments.length === 0 ? (
            <p className="text-center text-on-surface-variant py-10">
              {documents.length === 0 ? "아직 등록된 매뉴얼이 없습니다." : "검색 결과가 없습니다."}
            </p>
          ) : (
            visibleDocuments.map((doc, idx) => (
              <div
                key={doc.id}
                className={`flex items-center gap-4 py-3 min-h-[82px] ${idx !== visibleDocuments.length - 1 ? "border-b border-outline-variant" : ""}`}
              >
                <span
                  className={`px-3 py-1 rounded-full text-xs font-bold shrink-0 ${
                    CATEGORY_BADGE_STYLES[doc.category]?.className ?? "bg-gray-100 text-gray-600"
                  }`}
                >
                  {CATEGORY_BADGE_STYLES[doc.category] ? `${CATEGORY_BADGE_STYLES[doc.category].emoji} ` : ""}
                  {doc.category}
                </span>
                <span className="flex-1 min-w-0 font-bold text-on-surface truncate">{doc.title}</span>
                {/* Fixed-width two-line date block so every row's dates line up
                    in a column; documents uploaded before the revision fields
                    existed just show the second line. */}
                <div className="shrink-0 hidden md:flex flex-col justify-center gap-1 w-[216px] text-xs">
                  {doc.revisionDate && (
                    <p className="flex items-center gap-1.5 whitespace-nowrap">
                      <span className="text-gray-500">신설·개정일</span>
                      <span className="text-gray-800 font-medium">{doc.revisionDate.replaceAll("-", ".")}</span>
                      <span
                        className={`px-2 py-0.5 rounded text-xs font-bold ${
                          REVISION_BADGE_STYLES[doc.revisionType] ?? "bg-gray-100 text-gray-600"
                        }`}
                      >
                        [{doc.revisionType}]
                      </span>
                    </p>
                  )}
                  <p className="flex items-center gap-1.5 whitespace-nowrap">
                    <span className="text-gray-500">사이트 등록일</span>
                    <span className="text-gray-800 font-medium">{formatDateDot(doc.createdAt)}</span>
                  </p>
                </div>
                {isAdmin && (
                  <button
                    onClick={() => setEditingDocument(doc)}
                    title="매뉴얼 수정"
                    className="w-8 h-8 flex items-center justify-center rounded-full text-on-surface-variant hover:text-blue-600 hover:bg-blue-50 transition-colors shrink-0"
                  >
                    <Pencil className="w-[18px] h-[18px]" />
                  </button>
                )}
                {isAdmin && (
                  <button
                    onClick={() => handleDelete(doc.id, doc.title)}
                    title="삭제"
                    className="w-8 h-8 flex items-center justify-center rounded-full text-on-surface-variant hover:text-error hover:bg-error/10 transition-colors shrink-0"
                  >
                    <span className="material-symbols-outlined text-[18px]">delete</span>
                  </button>
                )}
                {/* Same-width action column: 미리보기 stacked above 다운로드 so the
                    buttons stay compact, the title keeps its room, and every
                    row's download button lines up. 다운로드 always gives the
                    original file; 미리보기 opens the preview PDF (or the
                    original when that is itself a PDF) — shown on phones too,
                    since the panel falls back to a download prompt in browsers
                    that can't render PDFs inline. */}
                {(() => {
                  const original = getOriginal(doc);
                  const previewTarget = getPreviewTarget(doc);
                  if (!original) return null;
                  const ext = extensionOf(original.filename).toUpperCase();
                  return (
                    <div className="shrink-0 w-[92px] flex flex-col justify-center gap-0.5">
                      {previewTarget && (
                        <button
                          onClick={() => setPreviewDocument({ title: doc.title, file: previewTarget })}
                          title="PDF 미리보기"
                          className="flex w-full items-center justify-center gap-1 py-1 rounded-full border border-primary text-primary text-[12px] font-bold whitespace-nowrap hover:bg-primary-fixed active:scale-95 transition-all"
                        >
                          <span className="material-symbols-outlined text-[15px]">visibility</span>
                          미리보기
                        </button>
                      )}
                      <a
                        href={`${original.fileUrl}?download=1`}
                        title={getPreviewFile(doc) ? `${ext} 원본 다운로드` : `${ext} 다운로드`}
                        className="flex w-full items-center justify-center gap-1 py-1 rounded-full bg-primary text-white text-[12px] font-bold whitespace-nowrap hover:opacity-90 active:scale-95 transition-all"
                      >
                        <span className="material-symbols-outlined text-[15px]">download</span>
                        다운로드
                      </a>
                    </div>
                  );
                })()}
              </div>
            ))
          )}
        </div>

        {/* Pagination */}
        {totalPages > 1 && (
          <div className="w-full flex justify-center items-center mt-6 gap-2">
            <button
              onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
              disabled={currentPage === 1}
              className="w-9 h-9 flex items-center justify-center rounded-md text-on-surface-variant hover:bg-gray-100 transition-colors disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-transparent"
            >
              <span className="material-symbols-outlined text-[20px]">chevron_left</span>
            </button>
            {Array.from({ length: totalPages }, (_, i) => i + 1).map((page) => (
              <button
                key={page}
                onClick={() => setCurrentPage(page)}
                className={
                  page === currentPage
                    ? "w-9 h-9 flex items-center justify-center rounded-md bg-blue-600 text-white font-bold text-label-sm"
                    : "w-9 h-9 flex items-center justify-center rounded-md text-on-surface-variant hover:bg-gray-100 transition-colors text-label-sm"
                }
              >
                {page}
              </button>
            ))}
            <button
              onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
              disabled={currentPage === totalPages}
              className="w-9 h-9 flex items-center justify-center rounded-md text-on-surface-variant hover:bg-gray-100 transition-colors disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-transparent"
            >
              <span className="material-symbols-outlined text-[20px]">chevron_right</span>
            </button>
          </div>
        )}
      </main>

      {/* Bottom-left, matching the sidebar pages' feedback button. */}
      <div className="fixed bottom-6 left-6 z-50">
        <FeedbackButton
          variant="fab"
          pageTitle={selectedCategory === "전체" ? "개별업무매뉴얼" : `개별업무매뉴얼 > ${selectedCategory}`}
        />
      </div>

      {previewDocument && (
        <PdfPreviewPanel title={previewDocument.title} file={previewDocument.file} onClose={closePreview} />
      )}

      {isUploadModalOpen && (
        <DocumentFormModal
          mode="create"
          isSubmitting={isSubmitting}
          onClose={() => setIsUploadModalOpen(false)}
          onSubmit={handleUpload}
        />
      )}

      {editingDocument && (
        <DocumentFormModal
          mode="edit"
          initialValues={editingDocument}
          isSubmitting={isSubmitting}
          onClose={() => setEditingDocument(null)}
          onSubmit={handleEditSave}
        />
      )}
    </div>
  );
}

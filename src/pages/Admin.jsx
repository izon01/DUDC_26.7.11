import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import Header from "../components/Header";
import HeroBanner from "../components/HeroBanner";
import { useAuth } from "../context/AuthContext";
import { parseJsonSafely } from "../utils/http";
import { FEEDBACK_STATUSES, getFeedbackType } from "../utils/feedback";

const TABS = [
  { key: "dashboard", label: "대시보드" },
  { key: "users", label: "유저 관리" },
  { key: "feedback", label: "의견 관리" },
];

const ROLE_LABELS = { admin: "관리자", user: "일반 유저" };

function formatDate(iso) {
  return new Date(iso).toLocaleDateString("ko-KR");
}

function StatCard({ icon, label, value, unit, trendText, iconBg, iconColor, actionLabel = "자세히 보기 →", actionTo, onActionClick }) {
  return (
    <div className="bg-white border border-gray-100 rounded-xl shadow-sm p-6 flex flex-col">
      {/* Top: icon + title */}
      <div className="flex items-center gap-3">
        <span className={`${iconBg} ${iconColor} p-3 rounded-full flex items-center justify-center shrink-0`}>
          <span className="material-symbols-outlined">{icon}</span>
        </span>
        <p className="text-gray-600 text-sm font-medium">{label}</p>
      </div>

      {/* Bottom: number + unit, trend badge — pushed to the right */}
      <div className="mt-4 flex flex-col items-end text-right">
        <p className="text-3xl font-extrabold text-gray-900">
          {value}
          <span className="text-base font-medium text-gray-500 ml-1">{unit}</span>
        </p>
        <span className="text-emerald-600 bg-emerald-50 px-2 py-1 rounded-full text-xs font-medium inline-block mt-2">
          {trendText}
        </span>
      </div>

      {/* Action link */}
      <div className="border-t border-gray-100 mt-4 pt-3 flex justify-end">
        {actionTo ? (
          <Link to={actionTo} className="text-xs text-gray-400 font-medium hover:text-gray-600 cursor-pointer">
            {actionLabel}
          </Link>
        ) : (
          <button
            type="button"
            onClick={onActionClick}
            className="text-xs text-gray-400 font-medium hover:text-gray-600 cursor-pointer"
          >
            {actionLabel}
          </button>
        )}
      </div>
    </div>
  );
}

function Avatar({ name }) {
  return (
    <div className="w-9 h-9 rounded-full bg-gray-100 flex items-center justify-center text-sm font-bold text-gray-600 shrink-0">
      {name?.charAt(0) ?? "?"}
    </div>
  );
}

function StatusSelect({ feedback, onChange, disabled }) {
  const status = FEEDBACK_STATUSES.find((s) => s.key === feedback.status) ?? FEEDBACK_STATUSES[0];
  return (
    <select
      value={feedback.status}
      onChange={(e) => onChange(feedback, e.target.value)}
      disabled={disabled}
      aria-label="처리 상태 변경"
      className={`pl-3 pr-8 py-1.5 rounded-lg border text-xs font-bold focus:ring-0 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${status.style}`}
    >
      {FEEDBACK_STATUSES.map((s) => (
        <option key={s.key} value={s.key}>
          {s.label}
        </option>
      ))}
    </select>
  );
}

function FeedbackDetailModal({ feedback, onClose, onStatusChange, onDelete, isPending }) {
  useEffect(() => {
    function onKeyDown(e) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const type = getFeedbackType(feedback.type);
  const details = [
    ["작성자", `${feedback.authorName} (${feedback.authorEmail})`],
    ["등록일시", new Date(feedback.createdAt).toLocaleString("ko-KR")],
    ["대상 페이지", feedback.pageTitle],
  ];

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/30 backdrop-blur-sm px-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-label="의견 상세 보기"
        className="w-full max-w-lg max-h-[90vh] flex flex-col bg-white rounded-2xl shadow-lg overflow-hidden"
      >
        <div className="px-8 pt-6 pb-4 flex items-center justify-between shrink-0">
          <h2 className="text-xl font-bold text-gray-900">의견 상세 보기</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="닫기"
            className="w-8 h-8 flex items-center justify-center rounded-full hover:bg-gray-100 transition-colors"
          >
            <span className="material-symbols-outlined text-gray-500">close</span>
          </button>
        </div>

        <div className="px-8 pb-8 space-y-5 overflow-y-auto">
          <div className="flex items-center justify-between gap-3">
            <span className={`px-2.5 py-0.5 rounded-full text-xs font-bold ${type.badge}`}>{type.label}</span>
            <StatusSelect feedback={feedback} onChange={onStatusChange} disabled={isPending} />
          </div>

          <dl className="space-y-3 text-sm">
            {details.map(([label, value]) => (
              <div key={label} className="flex gap-4">
                <dt className="w-20 shrink-0 text-gray-500">{label}</dt>
                <dd className="min-w-0 flex-1 text-gray-900 break-words">{value}</dd>
              </div>
            ))}
          </dl>

          <div>
            <p className="text-sm text-gray-500 mb-1.5">의견 내용</p>
            <div className="bg-gray-50 border border-gray-200 rounded-lg px-4 py-3 text-sm text-gray-900 whitespace-pre-wrap break-words max-h-[40vh] overflow-y-auto">
              {feedback.content}
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => onDelete(feedback)}
              disabled={isPending}
              className="px-4 py-2 rounded-lg border border-red-200 text-red-600 text-sm font-bold hover:bg-red-50 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
            >
              삭제
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function Admin() {
  const { user: currentUser, token } = useAuth();
  const [activeTab, setActiveTab] = useState("dashboard");

  const [stats, setStats] = useState(null);
  const [isLoadingStats, setIsLoadingStats] = useState(true);
  const [statsError, setStatsError] = useState("");

  const [users, setUsers] = useState([]);
  const [isLoadingUsers, setIsLoadingUsers] = useState(true);
  const [usersError, setUsersError] = useState("");
  const [pendingUserId, setPendingUserId] = useState(null);

  const [feedbacks, setFeedbacks] = useState([]);
  const [feedbackLoaded, setFeedbackLoaded] = useState(false);
  const [isLoadingFeedback, setIsLoadingFeedback] = useState(true);
  const [feedbackError, setFeedbackError] = useState("");
  const [pendingFeedbackId, setPendingFeedbackId] = useState(null);
  const [feedbackFilter, setFeedbackFilter] = useState("all");
  // Id only (not the object) so the modal always reflects the latest status
  // after a change made from inside it.
  const [detailFeedbackId, setDetailFeedbackId] = useState(null);
  const detailFeedback = feedbacks.find((f) => f.id === detailFeedbackId) ?? null;
  const closeDetail = useCallback(() => setDetailFeedbackId(null), []);

  useEffect(() => {
    let cancelled = false;

    async function loadStats() {
      try {
        const res = await fetch("/api/admin/stats", { headers: { Authorization: `Bearer ${token}` } });
        const data = await parseJsonSafely(res);
        if (!res.ok) throw new Error(data.message || "통계를 불러오지 못했습니다.");
        if (!cancelled) setStats(data);
      } catch (error) {
        if (!cancelled) setStatsError(error.message);
      } finally {
        if (!cancelled) setIsLoadingStats(false);
      }
    }

    loadStats();
    return () => {
      cancelled = true;
    };
  }, [token]);

  useEffect(() => {
    let cancelled = false;

    async function loadUsers() {
      try {
        const res = await fetch("/api/admin/users", { headers: { Authorization: `Bearer ${token}` } });
        const data = await parseJsonSafely(res);
        if (!res.ok) throw new Error(data.message || "유저 목록을 불러오지 못했습니다.");
        if (!cancelled) setUsers(data.users);
      } catch (error) {
        if (!cancelled) setUsersError(error.message);
      } finally {
        if (!cancelled) setIsLoadingUsers(false);
      }
    }

    loadUsers();
    return () => {
      cancelled = true;
    };
  }, [token]);

  // Loaded the first time the tab is opened, not on page mount — most admin
  // visits never look at it, and the first request may create the table.
  useEffect(() => {
    if (activeTab !== "feedback" || feedbackLoaded) return;
    let cancelled = false;

    async function loadFeedbacks() {
      try {
        const res = await fetch("/api/admin/feedback", { headers: { Authorization: `Bearer ${token}` } });
        const data = await parseJsonSafely(res);
        if (!res.ok) throw new Error(data.message || "의견 목록을 불러오지 못했습니다.");
        if (!cancelled) {
          setFeedbacks(data.feedbacks);
          setFeedbackLoaded(true);
        }
      } catch (error) {
        if (!cancelled) setFeedbackError(error.message);
      } finally {
        if (!cancelled) setIsLoadingFeedback(false);
      }
    }

    loadFeedbacks();
    return () => {
      cancelled = true;
    };
  }, [activeTab, feedbackLoaded, token]);

  async function updateFeedbackStatus(target, nextStatus) {
    if (nextStatus === target.status) return;
    setPendingFeedbackId(target.id);
    try {
      const res = await fetch(`/api/admin/feedback?id=${target.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ status: nextStatus }),
      });
      const data = await parseJsonSafely(res);
      if (!res.ok) throw new Error(data.message || "상태 변경에 실패했습니다.");
      setFeedbacks((prev) => prev.map((f) => (f.id === target.id ? data.feedback : f)));
    } catch (error) {
      window.alert(error.message);
    } finally {
      setPendingFeedbackId(null);
    }
  }

  async function deleteFeedback(target) {
    const confirmed = window.confirm("이 의견을 삭제하시겠습니까?\n이 작업은 되돌릴 수 없습니다.");
    if (!confirmed) return;

    setPendingFeedbackId(target.id);
    try {
      const res = await fetch(`/api/admin/feedback?id=${target.id}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await parseJsonSafely(res);
      if (!res.ok) throw new Error(data.message || "의견 삭제에 실패했습니다.");
      setFeedbacks((prev) => prev.filter((f) => f.id !== target.id));
    } catch (error) {
      window.alert(error.message);
    } finally {
      setPendingFeedbackId(null);
    }
  }

  async function updateRole(targetUser, nextRole) {
    setPendingUserId(targetUser.id);
    try {
      const res = await fetch(`/api/admin/users?id=${targetUser.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ role: nextRole }),
      });
      const data = await parseJsonSafely(res);
      if (!res.ok) throw new Error(data.message || "권한 변경에 실패했습니다.");
      setUsers((prev) => prev.map((u) => (u.id === targetUser.id ? data.user : u)));
    } catch (error) {
      window.alert(error.message);
    } finally {
      setPendingUserId(null);
    }
  }

  async function approveUser(targetUser) {
    setPendingUserId(targetUser.id);
    try {
      const res = await fetch(`/api/admin/users?id=${targetUser.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ status: "active" }),
      });
      const data = await parseJsonSafely(res);
      if (!res.ok) throw new Error(data.message || "가입 승인에 실패했습니다.");
      setUsers((prev) => prev.map((u) => (u.id === targetUser.id ? data.user : u)));
    } catch (error) {
      window.alert(error.message);
    } finally {
      setPendingUserId(null);
    }
  }

  async function deleteUser(targetUser) {
    const confirmed = window.confirm(
      `"${targetUser.name}"(${targetUser.email}) 계정을 정말 삭제하시겠습니까?\n이 작업은 되돌릴 수 없습니다.`
    );
    if (!confirmed) return;

    setPendingUserId(targetUser.id);
    try {
      const res = await fetch(`/api/admin/users?id=${targetUser.id}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await parseJsonSafely(res);
      if (!res.ok) throw new Error(data.message || "유저 삭제에 실패했습니다.");
      setUsers((prev) => prev.filter((u) => u.id !== targetUser.id));
    } catch (error) {
      window.alert(error.message);
    } finally {
      setPendingUserId(null);
    }
  }

  const waitingCount = users.filter((u) => u.status === "pending").length;
  // Sign-ups awaiting approval go to the top of the list.
  const sortedUsers = [...users].sort((a, b) => Number(b.status === "pending") - Number(a.status === "pending"));

  return (
    <div className="min-h-screen w-full flex flex-col bg-gray-50 text-on-surface">
      <Header />

      <main className="flex-1">
        <div className="max-w-container_max_width mx-auto px-4 md:px-8 lg:px-16 py-8 pb-16">
          <HeroBanner
            title={
              <>
                관리자 콘솔에서
                <br />
                DUDC를 운영하세요.
              </>
            }
            subtitle="가입자 현황을 확인하고 유저 권한을 관리할 수 있습니다."
            imageSrc="/img1.png"
            imageAlt="관리자"
          />

          <div className="mt-16 md:mt-20 flex justify-center">
            <div className="inline-flex bg-gray-100 rounded-full p-1 gap-1">
              {TABS.map((tab) => (
                <button
                  key={tab.key}
                  onClick={() => setActiveTab(tab.key)}
                  className={
                    tab.key === activeTab
                      ? "px-8 py-3 rounded-full bg-primary text-white font-bold text-base transition-all"
                      : "px-8 py-3 rounded-full text-gray-500 font-bold text-base hover:text-gray-700 transition-all"
                  }
                >
                  {tab.label}
                  {tab.key === "users" && waitingCount > 0 && (
                    <span
                      className="ml-2 px-2 py-0.5 rounded-full bg-red-500 text-white text-xs align-middle"
                      title="승인 대기"
                    >
                      {waitingCount}
                    </span>
                  )}
                </button>
              ))}
            </div>
          </div>

          {activeTab === "dashboard" ? (
            <section className="mt-12">
              {isLoadingStats ? (
                <p className="text-center text-gray-500 py-10">불러오는 중...</p>
              ) : statsError ? (
                <p className="text-center text-error py-10">{statsError}</p>
              ) : (
                <>
                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-6 mb-12">
                    <StatCard
                      icon="group"
                      label="총 가입자 수"
                      value={stats.totals.users}
                      unit="명"
                      trendText={`↑ 이번 주 ${stats.weekly.users}명 신규`}
                      iconBg="bg-blue-50"
                      iconColor="text-blue-600"
                      onActionClick={() => setActiveTab("users")}
                    />
                    <StatCard
                      icon="menu_book"
                      label="업무 매뉴얼"
                      value={stats.totals.workManuals}
                      unit="건"
                      trendText={`↑ 최근 ${stats.weekly.workManuals}건 추가`}
                      iconBg="bg-purple-50"
                      iconColor="text-purple-600"
                      actionTo="/work-manual"
                    />
                    <StatCard
                      icon="theater_comedy"
                      label="문화 포스트"
                      value={stats.totals.culturePosts}
                      unit="건"
                      trendText={`↑ 최근 ${stats.weekly.culturePosts}건 추가`}
                      iconBg="bg-amber-50"
                      iconColor="text-amber-600"
                      actionTo="/culture-manual"
                    />
                    <StatCard
                      icon="forum"
                      label="커뮤니티 게시글"
                      value={stats.totals.communityPosts}
                      unit="건"
                      trendText={`↑ 최근 ${stats.weekly.communityPosts}건 추가`}
                      iconBg="bg-green-50"
                      iconColor="text-green-600"
                      actionTo="/community"
                    />
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                    <div className="bg-white border border-gray-100 rounded-xl shadow-sm p-6">
                      <h3 className="font-bold text-gray-900 mb-4">최근 신규 가입 유저</h3>
                      {stats.recentUsers.length === 0 ? (
                        <p className="text-sm text-gray-500">아직 가입자가 없습니다.</p>
                      ) : (
                        <ul className="divide-y divide-gray-100">
                          {stats.recentUsers.map((u) => (
                            <li key={u.id} className="flex items-center gap-3 py-3 first:pt-0 last:pb-0 text-sm">
                              <Avatar name={u.name} />
                              <div className="min-w-0 flex-1">
                                <p className="font-medium text-gray-900 truncate">{u.name}</p>
                                <p className="text-gray-500 text-xs truncate">{u.email}</p>
                              </div>
                              <span className="text-gray-500 text-xs shrink-0">{formatDate(u.createdAt)}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>

                    <div className="bg-white border border-gray-100 rounded-xl shadow-sm p-6">
                      <h3 className="font-bold text-gray-900 mb-4">최근 등록된 커뮤니티 게시글</h3>
                      {stats.recentCommunityPosts.length === 0 ? (
                        <p className="text-sm text-gray-500">아직 게시글이 없습니다.</p>
                      ) : (
                        <ul className="divide-y divide-gray-100">
                          {stats.recentCommunityPosts.map((p) => (
                            <li key={p.id} className="flex items-center justify-between gap-2 py-3 first:pt-0 last:pb-0 text-sm">
                              <div className="min-w-0">
                                <p className="font-medium text-gray-900 truncate">{p.title}</p>
                                <p className="text-gray-500 text-xs truncate">{p.authorName}</p>
                              </div>
                              <span className="text-gray-500 text-xs shrink-0">{formatDate(p.createdAt)}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </div>
                </>
              )}
            </section>
          ) : activeTab === "users" ? (
            <section className="mt-12">
              {isLoadingUsers ? (
                <p className="text-center text-gray-500 py-10">불러오는 중...</p>
              ) : usersError ? (
                <p className="text-center text-error py-10">{usersError}</p>
              ) : (
                <div className="bg-white border border-gray-100 rounded-xl shadow-sm overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="bg-gray-50 border-b border-gray-100">
                        <th className="text-left px-6 py-3 font-bold text-gray-700 whitespace-nowrap">이름</th>
                        <th className="text-left px-6 py-3 font-bold text-gray-700 whitespace-nowrap">이메일</th>
                        <th className="text-left px-6 py-3 font-bold text-gray-700 whitespace-nowrap">권한</th>
                        <th className="text-left px-6 py-3 font-bold text-gray-700 whitespace-nowrap">가입일</th>
                        <th className="text-right px-6 py-3 font-bold text-gray-700 whitespace-nowrap">관리</th>
                      </tr>
                    </thead>
                    <tbody>
                      {sortedUsers.map((u) => {
                        const isSelf = u.id === currentUser.id;
                        const isPending = pendingUserId === u.id;
                        const isWaiting = u.status === "pending";
                        return (
                          <tr key={u.id} className="border-b border-gray-50 last:border-0 hover:bg-gray-50/50">
                            <td className="px-6 py-3 whitespace-nowrap">
                              <p className="font-medium text-gray-900">{u.name}</p>
                              {u.affiliation && <p className="text-sm text-gray-500">{u.affiliation}</p>}
                            </td>
                            <td className="px-6 py-3 text-gray-600 whitespace-nowrap">{u.email}</td>
                            <td className="px-6 py-3 whitespace-nowrap">
                              <span
                                className={
                                  u.role === "admin"
                                    ? "px-2.5 py-0.5 rounded-full bg-primary/10 text-primary text-xs font-bold"
                                    : "px-2.5 py-0.5 rounded-full bg-gray-100 text-gray-600 text-xs font-bold"
                                }
                              >
                                {ROLE_LABELS[u.role] ?? u.role}
                              </span>
                              {isWaiting && (
                                <span className="ml-1.5 px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-700 text-xs font-bold">
                                  승인 대기
                                </span>
                              )}
                            </td>
                            <td className="px-6 py-3 text-gray-500 whitespace-nowrap">{formatDate(u.createdAt)}</td>
                            <td className="px-6 py-3">
                              <div className="flex items-center justify-end gap-2">
                                {isWaiting ? (
                                  <button
                                    onClick={() => approveUser(u)}
                                    disabled={isPending}
                                    className="px-3 py-1.5 rounded-lg bg-primary text-white text-xs font-bold whitespace-nowrap hover:opacity-90 transition-opacity disabled:opacity-40 disabled:cursor-not-allowed"
                                  >
                                    승인
                                  </button>
                                ) : u.role === "admin" ? (
                                  <button
                                    onClick={() => updateRole(u, "user")}
                                    disabled={isSelf || isPending}
                                    title={isSelf ? "본인의 관리자 권한은 스스로 회수할 수 없습니다" : "권한 회수"}
                                    className="px-3 py-1.5 rounded-lg border border-gray-200 text-gray-700 text-xs font-bold whitespace-nowrap hover:bg-gray-100 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                                  >
                                    권한 회수
                                  </button>
                                ) : (
                                  <button
                                    onClick={() => updateRole(u, "admin")}
                                    disabled={isPending}
                                    className="px-3 py-1.5 rounded-lg border border-primary text-primary text-xs font-bold whitespace-nowrap hover:bg-primary-fixed transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                                  >
                                    관리자 부여
                                  </button>
                                )}
                                <button
                                  onClick={() => deleteUser(u)}
                                  disabled={isSelf || isPending}
                                  title={isSelf ? "본인 계정은 삭제할 수 없습니다" : "유저 삭제"}
                                  className="px-3 py-1.5 rounded-lg border border-red-200 text-red-600 text-xs font-bold whitespace-nowrap hover:bg-red-50 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                                >
                                  삭제
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          ) : (
            <section className="mt-12">
              {isLoadingFeedback ? (
                <p className="text-center text-gray-500 py-10">불러오는 중...</p>
              ) : feedbackError ? (
                <p className="text-center text-error py-10">{feedbackError}</p>
              ) : (
                <>
                  <div className="flex flex-wrap items-center gap-2 mb-4">
                    {[{ key: "all", label: "전체" }, ...FEEDBACK_STATUSES].map((s) => {
                      const count = s.key === "all" ? feedbacks.length : feedbacks.filter((f) => f.status === s.key).length;
                      return (
                        <button
                          key={s.key}
                          type="button"
                          onClick={() => setFeedbackFilter(s.key)}
                          className={
                            feedbackFilter === s.key
                              ? "px-4 py-1.5 rounded-full bg-gray-900 text-white text-sm font-bold"
                              : "px-4 py-1.5 rounded-full bg-white border border-gray-200 text-gray-600 text-sm font-bold hover:bg-gray-50"
                          }
                        >
                          {s.label} {count}
                        </button>
                      );
                    })}
                  </div>

                  <div className="bg-white border border-gray-100 rounded-xl shadow-sm overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="bg-gray-50 border-b border-gray-100">
                          <th className="text-left px-4 py-3 font-bold text-gray-700 whitespace-nowrap">등록일</th>
                          <th className="text-left px-4 py-3 font-bold text-gray-700 whitespace-nowrap">유형</th>
                          <th className="text-left px-4 py-3 font-bold text-gray-700 whitespace-nowrap">작성자</th>
                          <th className="text-left px-4 py-3 font-bold text-gray-700 whitespace-nowrap">대상 페이지</th>
                          <th className="text-left px-4 py-3 font-bold text-gray-700 whitespace-nowrap w-full max-w-[400px]">의견 내용</th>
                          <th className="text-left px-4 py-3 font-bold text-gray-700 whitespace-nowrap">상태</th>
                          <th className="text-right px-4 py-3 font-bold text-gray-700 whitespace-nowrap">관리</th>
                        </tr>
                      </thead>
                      <tbody>
                        {feedbacks
                          .filter((f) => feedbackFilter === "all" || f.status === feedbackFilter)
                          .map((f) => {
                            const type = getFeedbackType(f.type);
                            return (
                              <tr
                                key={f.id}
                                onClick={() => setDetailFeedbackId(f.id)}
                                className="border-b border-gray-50 last:border-0 cursor-pointer hover:bg-gray-50"
                              >
                                <td className="px-4 py-3 text-gray-500 whitespace-nowrap">{formatDate(f.createdAt)}</td>
                                <td className="px-4 py-3 whitespace-nowrap">
                                  <span className={`px-2.5 py-0.5 rounded-full text-xs font-bold ${type.badge}`}>
                                    {type.label}
                                  </span>
                                </td>
                                <td className="px-4 py-3 whitespace-nowrap">
                                  <p className="font-medium text-gray-900">{f.authorName}</p>
                                  <p className="text-xs text-gray-500">{f.authorEmail}</p>
                                </td>
                                <td className="px-4 py-3 text-gray-600">
                                  <div className="max-w-[200px] truncate" title={f.pageTitle}>
                                    {f.pageTitle}
                                  </div>
                                </td>
                                <td className="px-4 py-3 text-gray-800 w-full max-w-0">
                                  <div className="max-w-[400px] truncate" title={f.content}>
                                    {f.content}
                                  </div>
                                </td>
                                <td className="px-4 py-3 whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                                  <StatusSelect
                                    feedback={f}
                                    onChange={updateFeedbackStatus}
                                    disabled={pendingFeedbackId === f.id}
                                  />
                                </td>
                                <td className="px-4 py-3 text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                                  <button
                                    onClick={() => deleteFeedback(f)}
                                    disabled={pendingFeedbackId === f.id}
                                    className="px-3 py-1.5 rounded-lg border border-red-200 text-red-600 text-xs font-bold hover:bg-red-50 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                                  >
                                    삭제
                                  </button>
                                </td>
                              </tr>
                            );
                          })}
                      </tbody>
                    </table>
                    {feedbacks.length === 0 && (
                      <p className="text-center text-gray-500 text-sm py-10">아직 등록된 의견이 없습니다.</p>
                    )}
                  </div>
                </>
              )}
            </section>
          )}
        </div>
      </main>

      {detailFeedback && (
        <FeedbackDetailModal
          feedback={detailFeedback}
          onClose={closeDetail}
          onStatusChange={updateFeedbackStatus}
          onDelete={deleteFeedback}
          isPending={pendingFeedbackId === detailFeedback.id}
        />
      )}
    </div>
  );
}

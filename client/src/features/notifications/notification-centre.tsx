import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as api from "../../api/notifications";

export function NotificationBell() {
  const menu = useRef<HTMLDetailsElement>(null);
  const [open, setOpen] = useState(false);
  const query = useQuery({ queryKey: ["notifications", 1], queryFn: () => api.listNotifications(), refetchInterval: 60_000, retry: false });
  const unread = query.data?.unread ?? 0;
  return <details ref={menu} className="notification-menu" onToggle={(event) => setOpen(event.currentTarget.open)}
    onKeyDown={(event) => { if (event.key === "Escape" && menu.current) { menu.current.open = false; menu.current.querySelector("summary")?.focus(); } }}>
    <summary aria-label={`Notifications, ${unread} unread`}><svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 20h4" /></svg>{unread > 0 && <span className="notification-count">{unread > 99 ? "99+" : unread}</span>}</summary>
    {open && <div className="notification-popover"><NotificationList items={query.data?.items.slice(0, 5) ?? []} close={() => { if (menu.current) menu.current.open = false; }} />
      {query.error && <p role="status" className="muted">Notifications are unavailable.</p>}
      <Link to="/notifications" onClick={() => { if (menu.current) menu.current.open = false; }}>View all notifications</Link></div>}
  </details>;
}

export function NotificationList({ items, close, showHeading = true }: { items: api.Notification[]; close?: () => void; showHeading?: boolean }) {
  const client = useQueryClient();
  const refresh = () => { void client.invalidateQueries({ queryKey: ["notifications"] }); };
  const read = useMutation({ mutationFn: api.readNotification, onSuccess: refresh });
  const dismiss = useMutation({ mutationFn: api.dismissNotification, onSuccess: refresh });
  const all = useMutation({ mutationFn: api.readAllNotifications, onSuccess: refresh });
  return <div className="notification-list">
    <div className="notification-list-heading">{showHeading && <strong>Notifications</strong>}<button className="button-link" disabled={all.isPending} onClick={() => all.mutate()}>Mark all read</button></div>
    {items.length === 0 && <p className="muted">No notifications yet.</p>}
    {items.map((item) => <article key={item.id} className={item.readAt ? "" : "notification-unread"}>
      <Link to={item.destination} onClick={() => { if (!item.readAt) read.mutate(item.id); close?.(); }}><strong>{item.title}</strong></Link>
      <p>{item.body}</p><small>{new Date(item.createdAt).toLocaleString()}</small>
      <div className="notification-actions">{!item.readAt && <button className="button-link" onClick={() => read.mutate(item.id)}>Mark read</button>}
        <button className="button-link" onClick={() => dismiss.mutate(item.id)}>Dismiss</button></div>
    </article>)}
    {(read.error || dismiss.error || all.error) && <p className="form-error" role="alert">Could not update notifications. Please retry.</p>}
  </div>;
}

export function NotificationsPage() {
  const [page, setPage] = useState(1);
  const query = useQuery({ queryKey: ["notifications", page], queryFn: () => api.listNotifications(page), retry: false });
  return <main className="dashboard"><h1>Notifications</h1>
    {query.isLoading && <p role="status">Loading notifications…</p>}
    {query.error && <p role="alert" className="form-error">{query.error.message}</p>}
    {query.data && <><NotificationList items={query.data.items} showHeading={false} /><div className="pagination">
      <button className="secondary-button" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
      <span>Page {page} of {Math.max(1, query.data.totalPages)}</span>
      <button className="secondary-button" disabled={page >= query.data.totalPages} onClick={() => setPage(page + 1)}>Next</button>
    </div></>}
  </main>;
}

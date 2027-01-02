import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { getEsoIconUrl } from "@/lib/utils";
import { requestUrl } from "@/lib/requestForm";
import { STATUS, TYPE, gold, requestSpecs, timeLeft, totalOffer } from "@/lib/requests";
import Gold from "@/components/Gold";
import MarketNow from "@/components/requests/MarketNow";
import { ReportButton } from "@/components/ReportButton";
import "@/styles/marketplace.css";
import "@/styles/requests-builds.css";

const place = ({ pathname, search, hash }) => ({ from: { pathname, search, hash } });

function ClaimTimer({ expires }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const seconds = Math.floor((new Date(expires) - now) / 1000);
  if (!expires || Number.isNaN(seconds)) return null;
  if (seconds <= 0) return <>Claim expired</>;
  return <>{Math.floor(seconds / 3600)}h {Math.floor(seconds / 60) % 60}m {seconds % 60}s left</>;
}

const STEPS = ["OPEN", "IN_PROGRESS", "COMPLETED", "FULFILLED"];

/** How far an order has come. Cancelled and expired ones have no steps left, so they only say so. */
function Progress({ status }) {
  const at = STEPS.indexOf(status);
  if (at < 0) return <p className="request-ended">{STATUS[status] || status}</p>;
  return <ol className="request-steps" aria-label="Progress">
    {STEPS.map((step, index) => <li key={step} className={index <= at ? "is-reached" : undefined} aria-current={index === at ? "step" : undefined}>{STATUS[step]}</li>)}
  </ol>;
}

function Actions({ request, isOwner, isClaimer, currentUser, loginFrom, busy, on }) {
  const button = (label, action, className = "market-secondary") =>
    <button key={label} className={className} disabled={busy} onClick={() => action(request.id)}>{label}</button>;
  const confirm = button("Confirm delivery", on.onFulfill, "exchange-primary");
  if (request.status === "OPEN") {
    if (isOwner) return button("Cancel request", on.onCancel);
    if (currentUser) return button("Claim order", on.onClaim, "exchange-primary");
    return loginFrom ? <Link to="/login" state={place(loginFrom)} className="market-secondary">Sign in to claim</Link>
      : <button className="market-secondary" disabled>Sign in to claim</button>;
  }
  if (request.status === "IN_PROGRESS") {
    if (isClaimer) return <>{button("Mark as sent", on.onComplete, "exchange-primary")}{button("Release claim", on.onUnclaim)}</>;
    if (isOwner) return <>{confirm}{button("Remove", on.onUnclaim)}<p>Remove takes the claim away and reopens the request.</p></>;
  }
  if (request.status === "COMPLETED") {
    if (isOwner) return <>{confirm}{button("Remove", on.onUnclaim)}<p>Remove takes the claim away and reopens the request.</p></>;
    if (isClaimer) return <>{button("Release", on.onUnclaim)}<p>Waiting for the buyer to confirm.</p></>;
  }
  if (isOwner && ["EXPIRED", "CANCELLED"].includes(request.status)) return <Link to={requestUrl(request, request.server)} className="market-secondary">Post again</Link>;
  return null;
}

export function RequestCard({ request, currentUser, detailsFrom, loginFrom = detailsFrom, isClaiming = false, isCanceling = false, ...on }) {
  const [copied, setCopied] = useState("");
  const [copyFallback, setCopyFallback] = useState("");
  if (!request) return null;
  const copy = async (text, type) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(type);
      setCopyFallback("");
    } catch {
      setCopied("");
      setCopyFallback(text);
    }
  };
  const isOwner = Boolean(currentUser) && currentUser.id === request.user_id;
  const isClaimer = Boolean(currentUser) && currentUser.id === request.claimed_by_user_id;
  const amount = `${request.quantity > 1 ? `${request.quantity}x ` : ""}${request.item_name || "Item"}`;
  const title = `${request.quantity > 1 ? `${request.quantity.toLocaleString()} × ` : ""}${request.item_name || "Item"}`;
  const total = gold(totalOffer(request));
  const whisper = `/w ${request.buyer_display_handle} Hello! I can fulfill your ${request.request_type === "CRAFTING" ? "crafting order" : "WTB request"} for ${amount} (${total} C.O.D.).`;
  const note = `${amount}${request.set_name ? ` (${request.set_name})` : ""} - Requested on ESO Marketplace`;
  const claimer = request.claimed_by_handle;

  return <article className="request-card" aria-label={`${request.item_name} request`}>
    <div className="request-main">
    <div className="request-item">
      <span className="market-art">{request.icon_url && <img src={getEsoIconUrl(request.icon_url)} alt={request.item_name} onError={event => { event.target.style.display = "none"; }} />}</span>
      <div>
        <h2 className={`quality-${request.quality || 1}`}>{detailsFrom ? <Link to={`/requests/${request.id}`} state={place(detailsFrom)}>{title}</Link> : title}</h2>
        <ul className="request-specs">{requestSpecs(request).map(spec => <li key={spec}>{spec}</li>)}</ul>
      </div>
    </div>
    <Progress status={request.status} />
    {request.delivery_notes && <p className="request-note">{request.delivery_notes}</p>}
    <dl className="request-facts">
      <div><dt>Type</dt><dd>{TYPE[request.request_type]}, {request.server}</dd></div>
      {request.status === "OPEN" && request.expires_at && <div><dt>Expires</dt><dd>{timeLeft(request.expires_at)}</dd></div>}
      {request.buyer_display_handle && <div><dt>Buyer</dt><dd>{request.buyer_display_handle}</dd></div>}
      {request.status === "IN_PROGRESS" && claimer && <div><dt>Claimed by</dt><dd>{claimer}</dd></div>}
      {request.status === "IN_PROGRESS" && request.claim_expires_at && <div><dt>Claim</dt><dd><ClaimTimer expires={request.claim_expires_at} /></dd></div>}
      {["COMPLETED", "FULFILLED"].includes(request.status) && claimer && <div><dt>Seller</dt><dd>{claimer}</dd></div>}
    </dl>
    <div className="request-actions">
      <Actions {...{ request, isOwner, isClaimer, currentUser, loginFrom, on }} busy={isClaiming || isCanceling} />
      {!isOwner && request.buyer_display_handle && <button className="market-link" onClick={() => copy(whisper, "whisper")}>{copied === "whisper" ? "Copied" : "Copy whisper"}</button>}
      {!isOwner && <button className="market-link" onClick={() => copy(note, "note")}>{copied === "note" ? "Copied" : "Copy C.O.D. note"}</button>}
    </div>
    </div>
    <aside className="request-offer" aria-label={`Offer for ${title}`}>
      <span>{isOwner ? "You offer" : "Offer"}</span>
      <strong><Gold value={totalOffer(request)} /></strong>
      {request.quantity > 1 && <span><Gold value={request.offered_gold_price || 0} /> each</span>}
      {request.status === "OPEN" && request.game_item_id && <MarketNow id={request.game_item_id} quality={request.quality || 1} server={request.server} />}
    </aside>
    {loginFrom && !detailsFrom && !isOwner && <ReportButton kind="request" id={request.id} signedIn={Boolean(currentUser)} />}
    {copyFallback && <label>Copy this text <input readOnly value={copyFallback} onFocus={event => event.target.select()} /></label>}
  </article>;
}

export default RequestCard;

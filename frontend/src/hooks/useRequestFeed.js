import { useCallback, useEffect, useState } from "react";
import {
  fetchTradeRequests, fetchTradeRequest, claimTradeRequest, unclaimTradeRequest,
  completeTradeRequest, fulfillTradeRequest, cancelTradeRequest,
} from "../api/api";

export function useRequestFeed(params, accountId, { enabled = true, detailId } = {}) {
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState(null);
  const [notice, setNotice] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const serialized = JSON.stringify(params);
  const key = JSON.stringify([serialized, accountId, enabled, detailId, revision]);
  const refresh = useCallback(() => setRevision(value => value + 1), []);

  useEffect(() => {
    if (!enabled) return;
    let current = true;
    async function read() {
      try {
        const response = detailId ? await fetchTradeRequest(detailId) : await fetchTradeRequests(JSON.parse(serialized));
        if (response?.error) throw new Error(response.error);
        const rows = detailId ? [response] : response?.requests;
        if (!Array.isArray(rows) || (detailId && !response?.id) || (!detailId && !Number.isSafeInteger(response?.total))) {
          throw new Error("The server returned an incomplete response.");
        }
        if (current) setResult({ key, accountId, detailId, rows, total: detailId ? 1 : response.total });
      } catch (error) {
        if (current) setResult({ key, error: error.message || "Unable to load requests." });
      }
    }
    read();
    return () => { current = false; };
  }, [key, enabled, serialized, detailId]);

  async function change(id, operation) {
    if (operation === cancelTradeRequest && !window.confirm("Cancel this request?")) return;
    setNotice(null);
    setBusyId(id);
    try {
      const response = await operation(id);
      if (!response?.success) throw new Error(response?.error || "Unable to update this request.");
    } catch (error) {
      setNotice({ accountId, text: error.message });
    } finally {
      setBusyId(null);
      refresh();
    }
  }

  // What was on screen stays there while the same person's next answer loads.
  const shown = enabled && result?.rows && result.accountId === accountId && result.detailId === detailId ? result : null;
  return {
    requests: shown?.rows || [], totalCount: shown?.total, ready: Boolean(shown), error: result?.key === key ? result.error : undefined,
    loading: enabled && result?.key !== key, refresh, busyId,
    notice: notice?.accountId === accountId ? notice?.text : null,
    actions: {
      onClaim: id => change(id, claimTradeRequest), onUnclaim: id => change(id, unclaimTradeRequest),
      onComplete: id => change(id, completeTradeRequest), onFulfill: id => change(id, fulfillTradeRequest),
      onCancel: id => change(id, cancelTradeRequest),
    },
  };
}

"use client";
import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { useVillage } from "./store";

export function NewsRefreshButton() {
  const { reload } = useVillage();
  const [ready, setReady] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  useEffect(() => setReady(true), []);
  return (
    <button
      type="button"
      className="icon-btn text-muted"
      aria-label={refreshing ? "소식 새로고침 중" : "소식 새로고침"}
      title="소식 새로고침"
      disabled={!ready || refreshing}
      onClick={async () => {
        setRefreshing(true);
        try {
          await reload(true);
        } finally {
          setRefreshing(false);
        }
      }}
    >
      <RefreshCw
        size={18}
        aria-hidden="true"
        className={refreshing ? "loading-progress" : undefined}
      />
    </button>
  );
}

"use client";
import { useState } from "react";
export function Share({ personal = false }: { personal?: boolean }) {
  const [note, setNote] = useState("");
  return (
    <>
      <button
        type="button"
        onClick={async () => {
          const url = personal
            ? location.origin + "/play/fortune"
            : location.href.split("#")[0];
          try {
            if (navigator.share) await navigator.share({ url });
            else {
              await navigator.clipboard.writeText(url);
              setNote("링크를 복사했어요.");
            }
          } catch (e) {
            if (!(e instanceof DOMException && e.name === "AbortError"))
              setNote("주소를 복사해 공유해 주세요.");
          }
        }}
      >
        {personal ? "운세 메뉴 공유" : "카드 공유"}
      </button>
      <span role="status">{note}</span>
    </>
  );
}

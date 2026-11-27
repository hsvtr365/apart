export const categories = {
  FOOD: "먹거리",
  NOTICE: "공고",
  MARKET: "요일장",
  LIFE: "생활",
} as const;
export type Category = keyof typeof categories;
export const categoryKeys = Object.keys(categories) as Category[];
export const publicationCategories = ["NOTICE", "LIFE"] as const;
export function isPublicationCategory(category: Category) {
  return category === "NOTICE" || category === "LIFE";
}
export const weekdayLabels = ["월", "화", "수", "목", "금", "토", "일"];
export type WeekdayLocation = {
  mapX: number | null;
  mapY: number | null;
  latitude: number | null;
  longitude: number | null;
};
export const seasonLabels: Record<string, string> = {
  SPRING: "봄",
  SUMMER: "여름",
  AUTUMN: "가을",
  WINTER: "겨울",
};
export type User = {
  id: string;
  nickname: string;
  building: string | null;
  permission?: number;
};
export type Comment = {
  id: string;
  body: string;
  authorId: string;
  author: string;
  createdAt: string;
};
export type Post = {
  lastPresenceReport?: { state: "ARRIVED" | "GONE"; observedAt: string } | null;
  presenceOccurrence?: string;
  presenceHistory?: PresenceLog[];
  hidden?: boolean;
  adminDeleted?: boolean;
  userDeleted?: boolean;
  id: string;
  title: string;
  body: string;
  category: Category;
  mapX: number | null;
  mapY: number | null;
  latitude?: number | null;
  longitude?: number | null;
  imageUrl: string | null;
  imageUrls?: string[];
  scheduleType: "WEEKLY" | "ONCE";
  startDate: string | null;
  finishDate: string | null;
  noticeStartDate?: string | null;
  noticeEndDate?: string | null;
  noticeKind?: "SHORT" | "ROUTINE" | null;
  weekdays: number[];
  weekdayLocations?: Record<string, WeekdayLocation>;
  seasons: string[];
  arrivalTime: string | null;
  departureTime: string | null;
  createdAt: string;
  authorId: string;
  updatedAt?: string;
  author: string;
  likes: number;
  authorBuilding?: string | null;
  liked: boolean;
  commentCount: number;
  comments: Comment[];
  presence: "ARRIVED" | "GONE" | null;
  presenceConfirmed?: boolean;
  observedAt: string | null;
};
export type Notice = {
  id: string;
  postId: string;
  commentId: string;
  title: string;
  body: string;
  author: string;
  readAt: string | null;
};
export type PresenceLog = {
  id: string;
  nickname: string;
  state: "ARRIVED" | "GONE";
  observedAt: string;
  occurrence: string;
};
export type PresenceHistory = {
  boundary?: string;
  hasOlder?: boolean;
  logs: PresenceLog[];
  nextCursor: string | null;
  occurrence: string;
};
export type Bootstrap = {
  todayPosts?: Post[];
  mode: "demo" | "live";
  user: User | null;
  posts: Post[];
  notifications: Notice[];
  kakaoReady: boolean;
  nextCursor: string | null;
};
export type PostInput = {
  hidden?: boolean;
  title: string;
  body: string;
  category: Category;
  mapX: number | null;
  mapY: number | null;
  latitude?: number | null;
  longitude?: number | null;
  imageUrl: string | null;
  imageUrls?: string[];
  scheduleType: "WEEKLY" | "ONCE";
  startDate: string | null;
  finishDate: string | null;
  noticeStartDate?: string | null;
  noticeEndDate?: string | null;
  noticeKind?: "SHORT" | "ROUTINE" | null;
  weekdays: number[];
  weekdayLocations?: Record<string, WeekdayLocation>;
  seasons: string[];
  arrivalTime: string | null;
  departureTime: string | null;
};
export function clock(iso: string) {
  return new Intl.DateTimeFormat("ko-KR", {
    timeZone: "Asia/Seoul",
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(iso));
}

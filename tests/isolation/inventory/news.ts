import {
  type DomainRoutes,
  notAllowed,
  pending,
} from "../../support/isolation-inventory";

export const newsRoutes: DomainRoutes<"news"> = {
  news: { GET: pending(14), ...notAllowed("POST", "PUT", "PATCH", "DELETE") },
  "news/[id]": {
    GET: pending(14),
    ...notAllowed("POST", "PUT", "PATCH", "DELETE"),
  },
  "news/[id]/attachments/[attachmentId]": {
    GET: pending(14),
    ...notAllowed("POST", "PUT", "PATCH", "DELETE"),
  },
  "news/[id]/pin": {
    POST: pending(14),
    DELETE: pending(14),
    ...notAllowed("GET", "PUT", "PATCH"),
  },
  "news/images/[imageId]": {
    GET: pending(14),
    ...notAllowed("POST", "PUT", "PATCH", "DELETE"),
  },
  "news/publish": {
    POST: pending(14),
    ...notAllowed("GET", "PUT", "PATCH", "DELETE"),
  },
  "news/publish/[id]": {
    GET: pending(14),
    PATCH: pending(14),
    DELETE: pending(14),
    ...notAllowed("POST", "PUT"),
  },
  "news/publish/[id]/attachments": {
    POST: pending(14),
    ...notAllowed("GET", "PUT", "PATCH", "DELETE"),
  },
  "news/publish/[id]/attachments/[attachmentId]": {
    DELETE: pending(14),
    ...notAllowed("GET", "POST", "PUT", "PATCH"),
  },
  "news/publish/[id]/status": {
    PUT: pending(14),
    ...notAllowed("GET", "POST", "PATCH", "DELETE"),
  },
  "news/publish/uploads": {
    POST: pending(14),
    ...notAllowed("GET", "PUT", "PATCH", "DELETE"),
  },
  "news/publish/uploads/[uploadId]": {
    DELETE: pending(14),
    ...notAllowed("GET", "POST", "PUT", "PATCH"),
  },
};

import {
  coveredBy,
  type DomainRoutes,
  notAllowed,
} from "../../support/isolation-inventory";

const covered = coveredBy("tests/isolation/news.isolation.test.ts");

export const newsRoutes: DomainRoutes<"news"> = {
  news: { GET: covered, ...notAllowed("POST", "PUT", "PATCH", "DELETE") },
  "news/[id]": {
    GET: covered,
    ...notAllowed("POST", "PUT", "PATCH", "DELETE"),
  },
  "news/[id]/attachments/[attachmentId]": {
    GET: covered,
    ...notAllowed("POST", "PUT", "PATCH", "DELETE"),
  },
  "news/[id]/pin": {
    POST: covered,
    DELETE: covered,
    ...notAllowed("GET", "PUT", "PATCH"),
  },
  "news/images/[imageId]": {
    GET: covered,
    ...notAllowed("POST", "PUT", "PATCH", "DELETE"),
  },
  "news/publish": {
    POST: covered,
    ...notAllowed("GET", "PUT", "PATCH", "DELETE"),
  },
  "news/publish/[id]": {
    GET: covered,
    PATCH: covered,
    DELETE: covered,
    ...notAllowed("POST", "PUT"),
  },
  "news/publish/[id]/attachments": {
    POST: covered,
    ...notAllowed("GET", "PUT", "PATCH", "DELETE"),
  },
  "news/publish/[id]/attachments/[attachmentId]": {
    DELETE: covered,
    ...notAllowed("GET", "POST", "PUT", "PATCH"),
  },
  "news/publish/[id]/status": {
    PUT: covered,
    ...notAllowed("GET", "POST", "PATCH", "DELETE"),
  },
  "news/publish/uploads": {
    POST: covered,
    ...notAllowed("GET", "PUT", "PATCH", "DELETE"),
  },
  "news/publish/uploads/[uploadId]": {
    DELETE: covered,
    ...notAllowed("GET", "POST", "PUT", "PATCH"),
  },
};

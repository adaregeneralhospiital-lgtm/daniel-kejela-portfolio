export const ACCESS_KEY_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export const FIELDS = {
  projects: {
    strings: ["id", "category", "title", "description", "visual", "url", "conceptUrl"],
    lists: ["tags"],
  },
  experience: {
    strings: ["id", "date", "role", "tag", "organization", "description"],
    lists: ["highlights"],
  },
  skills: {
    strings: ["id", "icon", "title", "description"],
    lists: ["tags"],
  },
  education: {
    strings: ["id", "year", "title", "institution", "details"],
    lists: [],
  },
  contact: {
    strings: ["email", "phone", "location"],
    lists: [],
  },
  profile: {
    strings: ["portrait"],
    lists: [],
  },
  updates: {
    strings: ["id", "title", "date", "category", "summary", "image"],
    lists: [],
  },
};

export function validAccessKey(value) {
  return typeof value === "string" && ACCESS_KEY_PATTERN.test(value);
}

export function validImagePath(value, required = false) {
  if (!value) return !required;
  return value === "assets/portrait.png" ||
    /^assets\/uploads\/[a-f0-9]{32}\.(?:jpg|png|webp)$/.test(value);
}

export function validUrl(value) {
  if (!value) return true;
  if (/^[A-Za-z][A-Za-z0-9+.-]*:/.test(value)) {
    try {
      const parsed = new URL(value);
      return parsed.protocol === "https:" && Boolean(parsed.host);
    } catch {
      return false;
    }
  }
  return !value.startsWith("//") &&
    !value.split("/").includes("..") &&
    !/[\r\n\\]/.test(value);
}

export function validateContent(section, value) {
  if (!Object.hasOwn(FIELDS, section)) throw new Error("Unknown content section.");
  const schema = FIELDS[section];

  if (section === "profile") {
    if (!isPlainObject(value) || !hasExactKeys(value, ["portrait"])) {
      throw new Error("Profile details must include a portrait image path.");
    }
    if (typeof value.portrait !== "string" || !validImagePath(value.portrait, true)) {
      throw new Error("Choose the bundled portrait or upload a supported image.");
    }
    return { portrait: value.portrait };
  }

  if (section === "contact") {
    if (!isPlainObject(value) || !hasExactKeys(value, schema.strings)) {
      throw new Error("Contact details must include email, phone, and location.");
    }
    const result = {};
    for (const field of schema.strings) {
      const entry = value[field];
      if (typeof entry !== "string" || !entry.trim() || entry.length > 200) {
        throw new Error("Contact fields must be non-empty text under 200 characters.");
      }
      result[field] = entry.trim();
    }
    if (!result.email.includes("@") || /[\r\n]/.test(result.email)) {
      throw new Error("Enter a valid contact email address.");
    }
    return result;
  }

  if (!Array.isArray(value) || value.length > 40) {
    throw new Error("Section content must be a list of at most 40 entries.");
  }

  const result = [];
  const seenIds = new Set();
  for (const item of value) {
    const expected = [...schema.strings, ...schema.lists];
    if (!isPlainObject(item) || !hasExactKeys(item, expected)) {
      throw new Error("Each item must contain exactly the expected fields.");
    }

    const cleaned = {};
    for (const field of schema.strings) {
      const entry = item[field];
      const limit = ["description", "details"].includes(field) ? 5000 : 500;
      if (typeof entry !== "string" || entry.length > limit) {
        throw new Error("Text fields must be strings within the allowed length.");
      }
      cleaned[field] = entry.trim();
    }
    for (const field of schema.lists) {
      const entries = item[field];
      if (!Array.isArray(entries) || entries.length > 50) {
        throw new Error("List fields must contain at most 50 text items.");
      }
      if (entries.some((entry) => typeof entry !== "string" || entry.length > 500)) {
        throw new Error("List items must be text under 500 characters.");
      }
      cleaned[field] = entries.map((entry) => entry.trim()).filter(Boolean);
    }

    if (!cleaned.id || cleaned.id.length > 80 || seenIds.has(cleaned.id)) {
      throw new Error("Every item must have a unique ID.");
    }
    seenIds.add(cleaned.id);

    if (section === "projects") {
      if (!["budget", "billing", "training", "hospital", "generic"].includes(cleaned.visual)) {
        throw new Error("Choose a supported project visual type.");
      }
      if (!validUrl(cleaned.url) || !validUrl(cleaned.conceptUrl)) {
        throw new Error("Project links must use HTTPS or a safe relative path.");
      }
    }
    if (section === "updates" && !validImagePath(cleaned.image)) {
      throw new Error("Update images must be uploaded through the admin.");
    }
    result.push(cleaned);
  }
  return result;
}

export function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function hasExactKeys(value, keys) {
  const actual = Object.keys(value).sort();
  const expected = [...keys].sort();
  return actual.length === expected.length && actual.every((key, index) => key === expected[index]);
}

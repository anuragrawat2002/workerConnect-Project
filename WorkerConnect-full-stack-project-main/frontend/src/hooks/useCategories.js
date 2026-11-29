import { useEffect, useState } from "react";
import { getCategories } from "../services/workerService";
import { OCCUPATIONS } from "../utils/constants";

// Categories are managed by admins, so the public site reads them from the API.
// Falls back to the built-in list if the API is unreachable or no categories are seeded yet.
const fallback = OCCUPATIONS.map((name) => ({ name }));
let cache = null;

export const useCategories = () => {
  const [categories, setCategories] = useState(cache || fallback);

  useEffect(() => {
    if (cache) return;
    getCategories()
      .then(({ data }) => {
        if (data.categories?.length) {
          cache = data.categories;
          setCategories(cache);
        }
      })
      .catch(() => {});
  }, []);

  return categories;
};

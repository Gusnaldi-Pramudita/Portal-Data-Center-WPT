import { useT } from "../i18n.jsx";

export default function LanguageToggle({ className = "" }) {
  const { language, setLanguage } = useT();
  const next = language === "id" ? "en" : "id";

  return (
    <button
      type="button"
      className={`language-toggle ${className}`}
      onClick={() => setLanguage(next)}
      aria-label={language === "id" ? "Switch to English" : "Ganti ke Bahasa Indonesia"}
      title={language === "id" ? "Switch to English" : "Ganti ke Bahasa Indonesia"}
    >
      {language === "id" ? "EN" : "ID"}
    </button>
  );
}
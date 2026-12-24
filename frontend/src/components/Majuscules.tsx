import React, { useEffect, useRef } from 'react';
import { majusculesAffichage, majusculesSaisie } from '../utils/majuscules';

// ==================================================================
// <Majuscules> : tout le contenu de la page s'affiche et se saisit
// en MAJUSCULES SANS ACCENTS (ponctuation conservée).
//
// Exception : tout élément (ou ses enfants) marqué data-casse-libre
// (ex. les champs « Commentaire ») garde sa casse d'origine.
//
// Non concernés : mots de passe, e-mails, nombres, dates, fichiers.
// ==================================================================

const ATTR_LIBRE = 'data-casse-libre';
const ATTRIBUTS_TEXTE = ['placeholder', 'title', 'label'] as const; // label : <optgroup>
const BALISES_IGNOREES = new Set(['SCRIPT', 'STYLE', 'TEXTAREA', 'NOSCRIPT']);
const TYPES_INPUT_TEXTE = new Set(['', 'text', 'search', 'tel', 'url']);

const estLibre = (el: Element | null): boolean => !!el && !!el.closest(`[${ATTR_LIBRE}]`);

// Setter natif : nécessaire pour que React détecte le changement de valeur (input contrôlé)
const setValeurNative = (el: HTMLInputElement | HTMLTextAreaElement, valeur: string) => {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
  if (setter) setter.call(el, valeur); else el.value = valeur;
};

const champConcerne = (cible: EventTarget | null): cible is HTMLInputElement | HTMLTextAreaElement => {
  if (cible instanceof HTMLTextAreaElement) return !cible.readOnly && !estLibre(cible);
  if (cible instanceof HTMLInputElement) {
    const type = (cible.getAttribute('type') || '').toLowerCase();
    return TYPES_INPUT_TEXTE.has(type) && !cible.readOnly && !estLibre(cible);
  }
  return false;
};

const Majuscules: React.FC<{ children: React.ReactNode; className?: string }> = ({ children, className }) => {
  const ref = useRef<HTMLDivElement>(null);

  // ---------- AFFICHAGE ----------
  useEffect(() => {
    const racine = ref.current;
    if (!racine) return;

    const traiterTexte = (noeud: Text) => {
      const parent = noeud.parentElement;
      if (!parent || BALISES_IGNOREES.has(parent.tagName) || parent.isContentEditable || estLibre(parent)) return;
      const actuel = noeud.data;
      const nouveau = majusculesAffichage(actuel);
      if (nouveau !== actuel) noeud.data = nouveau;
    };

    const traiterAttributs = (el: Element) => {
      if (estLibre(el)) return;
      ATTRIBUTS_TEXTE.forEach((attr) => {
        const v = el.getAttribute(attr);
        if (v) {
          const nv = majusculesAffichage(v);
          if (nv !== v) el.setAttribute(attr, nv);
        }
      });
    };

    const traiterArbre = (noeud: Node) => {
      if (noeud.nodeType === Node.TEXT_NODE) { traiterTexte(noeud as Text); return; }
      if (noeud.nodeType !== Node.ELEMENT_NODE) return;
      const el = noeud as Element;
      if (BALISES_IGNOREES.has(el.tagName) || el.hasAttribute(ATTR_LIBRE)) return;
      traiterAttributs(el);
      el.childNodes.forEach(traiterArbre);
    };

    traiterArbre(racine);

    const observer = new MutationObserver((mutations) => {
      for (const m of mutations) {
        if (m.type === 'characterData') traiterTexte(m.target as Text);
        else if (m.type === 'attributes') traiterAttributs(m.target as Element);
        else m.addedNodes.forEach(traiterArbre);
      }
    });
    observer.observe(racine, {
      subtree: true, childList: true, characterData: true,
      attributes: true, attributeFilter: [...ATTRIBUTS_TEXTE],
    });
    return () => observer.disconnect();
  }, []);

  // ---------- SAISIE ----------
  useEffect(() => {
    const racine = ref.current;
    if (!racine) return;

    const convertir = (el: HTMLInputElement | HTMLTextAreaElement) => {
      const avant = el.value;
      const apres = majusculesSaisie(avant);
      if (apres === avant) return false;
      const pos = el.selectionStart;
      setValeurNative(el, apres);
      if (pos != null) {
        try {
          const p = majusculesSaisie(avant.slice(0, pos)).length;
          el.setSelectionRange(p, p);
        } catch { /* certains types d'input ne gèrent pas la sélection */ }
      }
      return true;
    };

    // Phase de capture : la valeur est convertie AVANT que React lise l'évènement (onChange)
    const onInput = (e: Event) => {
      if ((e as InputEvent).isComposing) return;
      if (champConcerne(e.target)) convertir(e.target);
    };
    // Touches mortes / IME : conversion à la fin de la composition
    const onCompositionEnd = (e: Event) => {
      if (champConcerne(e.target) && convertir(e.target)) {
        e.target.dispatchEvent(new Event('input', { bubbles: true }));
      }
    };

    racine.addEventListener('input', onInput, true);
    racine.addEventListener('compositionend', onCompositionEnd, true);
    return () => {
      racine.removeEventListener('input', onInput, true);
      racine.removeEventListener('compositionend', onCompositionEnd, true);
    };
  }, []);

  return <div ref={ref} className={className}>{children}</div>;
};

export default Majuscules;

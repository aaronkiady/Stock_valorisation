"""
✅ Conversion des DONNÉES EXISTANTES en MAJUSCULES sans accents
   (articles, chantiers, stocks, mouvements — sauf commentaires).

Usage (dans le dossier backend, environnement virtuel activé) :
    python normaliser_majuscules_existant.py            -> aperçu, ne modifie rien
    python normaliser_majuscules_existant.py --appliquer -> applique les modifications

Faites une sauvegarde de la base avant (mysqldump).
"""
import sys
from app import create_app
from models import db, CHAMPS_MAJUSCULES, normaliser_majuscules

APPLIQUER = '--appliquer' in sys.argv


def main():
    app = create_app()
    with app.app_context():
        total = 0
        for modele, champs in CHAMPS_MAJUSCULES.items():
            nb = 0
            exemples = []
            for obj in modele.query.yield_per(500):
                for champ in champs:
                    avant = getattr(obj, champ, None)
                    if isinstance(avant, str):
                        apres = normaliser_majuscules(avant)
                        if apres != avant:
                            nb += 1
                            if len(exemples) < 5:
                                exemples.append(f'    {champ}: "{avant}" -> "{apres}"')
                            if APPLIQUER:
                                setattr(obj, champ, apres)
            print(f'{modele.__name__}: {nb} valeur(s) à convertir')
            for e in exemples:
                print(e)
            total += nb

        if not APPLIQUER:
            print(f'\nAPERÇU : {total} valeur(s). Relancez avec --appliquer pour enregistrer.')
            return
        try:
            db.session.commit()
            print(f'\nOK : {total} valeur(s) converties.')
        except Exception as e:
            db.session.rollback()
            print('\nERREUR, rien n\'a été modifié :', e)
            print('Cause probable : deux codes / références deviennent identiques une fois en majuscules '
                  '(ex. "abc" et "ABC"). Corrigez le doublon puis relancez.')
            sys.exit(1)


if __name__ == '__main__':
    main()

# ============================================================
#  Contrathèque — règles de vérification d'un contrat reçu d'un partenaire
#  Le correcteur (« Créer contrat à partir d'un partenaire ») applique les
#  règles communes, puis celles de la catégorie du type de contrat, repérée
#  par sa famille ou son nom (prestation, fourniture, location, etc.).
# ============================================================

COMMUNES = [
    ("PARTIES", "Parties identifiées complètement : raison sociale, forme, siège, RC, ICE, représentant habilité et sa qualité."),
    ("OBJET", "Objet précis et limité : ce qui est dû, où, quand, sans renvoi vague à des documents non annexés."),
    ("PRIX", "Prix, modalités de facturation et délai de paiement conformes à la loi 69-21 (60 jours, 120 jours au plus par accord) ; révision encadrée."),
    ("DUREE", "Durée déterminée ; pas de tacite reconduction sans préavis de non-renouvellement raisonnable au bénéfice des Domaines Agricoles."),
    ("RESILIATION", "Résiliation pour manquement après mise en demeure restée sans effet, préavis et conséquences de la fin du contrat prévus, équilibrés pour les Domaines Agricoles."),
    ("RESPONSABILITE", "Responsabilité du cocontractant engagée pour ses fautes ; aucune exonération ou plafond disproportionné au détriment des Domaines Agricoles."),
    ("ASSURANCE", "Assurances obligatoires du cocontractant (responsabilité civile notamment) et justificatifs à fournir."),
    ("FORCE_MAJEURE", "Force majeure définie au sens du DOC (art. 268-269), avec notification et suspension/résiliation encadrées."),
    ("CONFIDENTIALITE", "Confidentialité des informations des Domaines Agricoles et protection des données personnelles (loi 09-08)."),
    ("DROIT", "Droit marocain applicable et juridiction compétente au Maroc (de préférence Casablanca ou le siège des Domaines Agricoles)."),
    ("FORME", "Langue, nombre d'exemplaires, annexes listées et hiérarchie des documents."),
]

CATEGORIES = [
    ("prestation", ("prestation", "service", "transport", "gardiennage", "maîtrise", "intellectuelle", "maintenance"), [
        ("PRESTATIONS", "Description détaillée des prestations ou livrables, moyens humains et matériels engagés."),
        ("NIVEAU_SERVICE", "Niveau de service mesurable, pénalités de retard ou de non-conformité plafonnées raisonnablement et non libératoires."),
        ("PERSONNEL", "Personnel du prestataire sous sa seule autorité, déclaré à la CNSS, conforme au Code du travail ; pas de lien de subordination avec les Domaines Agricoles."),
        ("SOUS_TRAITANCE", "Sous-traitance interdite sans accord écrit préalable des Domaines Agricoles ; le prestataire reste responsable."),
        ("RECEPTION", "Réception ou constat de service fait avant paiement, avec réserves possibles."),
        ("PROPRIETE", "Propriété des livrables, études et données transférée aux Domaines Agricoles (prestation intellectuelle)."),
        ("TRANSPORT", "Pour un transport : véhicules conformes et assurés (passagers ou marchandises), conducteurs habilités, responsabilité du transporteur (Code de commerce)."),
    ]),
    ("fourniture", ("fourniture", "achat", "vente", "commercialisation", "semence", "multiplication", "équipement", "emballage", "agrume"), [
        ("SPECIFICATIONS", "Spécifications, qualité, normes et quantités précisées (bons de commande, tolérances)."),
        ("LIVRAISON", "Lieu, délai et modalités de livraison (Incoterm le cas échéant), pénalités de retard."),
        ("TRANSFERT", "Transfert de propriété et des risques défini (à la livraison ou à la réception)."),
        ("RECEPTION", "Réception contradictoire, droit de refus et remplacement aux frais du vendeur des lots non conformes."),
        ("GARANTIE", "Garantie des vices cachés (DOC art. 549 et s.) et garantie contractuelle, sans exclusion abusive."),
        ("TRACABILITE", "Traçabilité et conformité phytosanitaire ou ONSSA pour les produits agricoles et semences ; certification exigée."),
    ]),
    ("location", ("bail", "location", "loyer", "locat"), [
        ("BIEN", "Désignation précise du bien loué (adresse, superficie, références foncières) et usage autorisé."),
        ("ETAT_LIEUX", "États des lieux d'entrée et de sortie contradictoires."),
        ("LOYER", "Loyer, échéances, révision conforme à la loi (67-12 ou 49-16 selon le bail) et dépôt de garantie plafonné."),
        ("CHARGES", "Répartition des charges, impôts et réparations (grosses réparations au bailleur)."),
        ("CESSION", "Sous-location ou cession encadrée."),
        ("RESTITUTION", "Restitution du bien et du dépôt de garantie, délais et retenues justifiées."),
    ]),
    ("confidentialite", ("confidentialité", "nda", "secret"), [
        ("DEFINITION", "Définition des informations confidentielles et exclusions usuelles (domaine public, connues avant, communiquées par un tiers)."),
        ("USAGE", "Usage limité à l'objet, personnes autorisées liées par la même obligation."),
        ("DUREE_CONF", "Durée de l'obligation après la fin des échanges (au moins 3 à 5 ans)."),
        ("RESTITUTION", "Restitution ou destruction des informations sur demande."),
        ("SANCTION", "Sanction de la violation (dommages et intérêts, mesures urgentes)."),
    ]),
    ("partenariat", ("partenariat", "campagne", "financement", "avance"), [
        ("CONTRIBUTIONS", "Contributions et engagements de chaque partie chiffrés et datés."),
        ("REPARTITION", "Répartition des résultats, coûts et risques."),
        ("GOUVERNANCE", "Pilotage, reporting et décisions communes."),
        ("EXCLUSIVITE", "Exclusivité et non-concurrence limitées dans le temps et l'espace."),
        ("FINANCEMENT", "Pour un financement ou une avance : montant, échéancier de remboursement, garanties, taux (respect du taux maximum)."),
        ("SORTIE", "Sortie anticipée et sort des investissements."),
    ]),
    ("assurance", ("assurance", "dommages", "responsabilité civile", "risques", "personnes", "collectifs", "automobile", "engins", "incendie"), [
        ("GARANTIES", "Objet des garanties, biens et personnes assurés, capitaux et plafonds."),
        ("EXCLUSIONS", "Exclusions formelles et limitées (Code des assurances, loi 17-99), rédigées en caractères apparents."),
        ("FRANCHISES", "Franchises et plafonds adaptés au risque."),
        ("SINISTRE", "Délais de déclaration de sinistre et d'indemnisation, expertise."),
        ("PRIME", "Prime, échéances et conséquences du non-paiement selon la loi 17-99."),
        ("RESILIATION_ASS", "Résiliation et durée conformes au Code des assurances ; subrogation de l'assureur."),
    ]),
]


def categorie(fam, nom=""):
    """Catégorie du type de contrat d'après sa famille, puis son nom."""
    for texte in (str(fam or "").lower(), str(nom or "").lower()):
        for code, mots, _ in CATEGORIES:
            if any(m in texte for m in mots):
                return code
    return ""


def regles(fam, nom=""):
    """Règles applicables : communes + celles de la catégorie. Renvoie (catégorie, [(code, texte)])."""
    cat = categorie(fam, nom)
    propres = next((r for code, _, r in CATEGORIES if code == cat), [])
    return cat, COMMUNES + propres

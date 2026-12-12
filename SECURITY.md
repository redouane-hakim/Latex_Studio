# Données locales et signalement

Le bureau conserve les sources et les images dans le dossier choisi. Les sessions et les copies précédentes des fichiers sont enregistrées dans une base SQLite locale. Cette version stocke ces données en clair.

La compilation lance Tectonic avec le mode untrusted et un délai maximal. L’installation et la préparation du cache téléchargent les exécutables, les dépendances et les paquets de composition. Le module WASI fourni reçoit la sélection sur son entrée standard.

Le serveur optionnel de collaboration écoute sur la boucle locale. Le lien imprimé dans la console permet aux fenêtres qui le connaissent de modifier la source pendant la session. Fermer cette session arrête le partage.

Pour signaler un problème, transmettez au mainteneur la version du programme, le système utilisé et un exemple minimal sans données personnelles. Le dépôt d’origine décrit les objectifs de sécurité supplémentaires dans docs/adr/0002-securite.md.

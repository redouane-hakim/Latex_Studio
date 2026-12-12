//! Flux d'événements : la façon commune dont le backend « pousse » des nouvelles
//! (fichier modifié, compilation terminée…) vers ceux qui écoutent.
//!
//! Un flux se ferme simplement en **abandonnant** le [`EventStream`] (ou en
//! appelant [`EventStream::close`]) : le producteur le détecte avec
//! `sender.is_closed()` et s'arrête. Aucune fonction « stop » à appeler.

use tokio::sync::mpsc;

/// Côté producteur d'un flux d'événements.
pub type EventSender<E> = mpsc::Sender<E>;

/// Côté consommateur d'un flux d'événements.
#[derive(Debug)]
pub struct EventStream<E> {
    receiver: mpsc::Receiver<E>,
}

impl<E> EventStream<E> {
    /// Attend le prochain événement. Renvoie `None` quand le flux est terminé.
    pub async fn recv(&mut self) -> Option<E> {
        self.receiver.recv().await
    }

    /// Ferme le flux : les événements déjà en attente restent lisibles, mais le
    /// producteur ne peut plus en envoyer.
    pub fn close(&mut self) {
        self.receiver.close();
    }
}

/// Crée un flux d'événements borné. Une capacité de 0 est portée à 1.
#[must_use]
pub fn event_channel<E>(capacity: usize) -> (EventSender<E>, EventStream<E>) {
    let (sender, receiver) = mpsc::channel(capacity.max(1));
    (sender, EventStream { receiver })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn delivers_events_in_order_then_ends() {
        let (sender, mut stream) = event_channel::<u32>(4);
        sender.send(1).await.unwrap();
        sender.send(2).await.unwrap();
        drop(sender);
        assert_eq!(stream.recv().await, Some(1));
        assert_eq!(stream.recv().await, Some(2));
        assert_eq!(stream.recv().await, None);
    }

    #[tokio::test]
    async fn closing_the_stream_is_visible_to_the_producer() {
        let (sender, mut stream) = event_channel::<u32>(1);
        assert!(!sender.is_closed());
        stream.close();
        assert!(sender.is_closed());
        assert!(sender.send(1).await.is_err());
    }

    #[tokio::test]
    async fn zero_capacity_is_accepted() {
        let (sender, mut stream) = event_channel::<u8>(0);
        sender.send(9).await.unwrap();
        assert_eq!(stream.recv().await, Some(9));
    }
}

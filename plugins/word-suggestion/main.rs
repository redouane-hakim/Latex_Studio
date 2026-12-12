//! Propose le mot qui suit le plus souvent le dernier mot de la sélection.
//! Contrat WASI : texte UTF-8 sur stdin, proposition UTF-8 sur stdout.
use std::{collections::BTreeMap, io::{self, Read}};
fn suggest(text:&str)->Option<&str>{
    let tokens:Vec<_>=text.split_whitespace().collect();
    let last=*tokens.last()?;
    let mut counts=BTreeMap::new();
    for pair in tokens.windows(2){if pair[0].eq_ignore_ascii_case(last){*counts.entry(pair[1]).or_insert(0usize)+=1;}}
    counts.into_iter().max_by_key(|(_,count)|*count).map(|(word,_)|word)
}
fn main()->io::Result<()>{
    let mut text=String::new();io::stdin().take(256*1024).read_to_string(&mut text)?;
    if let Some(word)=suggest(&text){print!("{word}");}
    Ok(())
}
#[cfg(test)]
mod tests{
    use super::*;
    #[test] fn repeated_context(){assert_eq!(suggest("le résultat puis le résultat et le"),Some("résultat"));}
}

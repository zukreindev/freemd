// prints the notices of the embedded grammars and themes for scripts/notices.mjs

fn main() {
    print!("{}", two_face::acknowledgement::listing().to_md());
}

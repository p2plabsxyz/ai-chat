# peersky://p2p/ai-chat/

Chat with AI models that run on your own devices, in PeerSky Browser.

```mermaid
flowchart LR
  chat[AI Chat] --> peersky[PeerSky]
  peersky --> here[A model on this computer]
  peersky --> mesh[Your AI mesh devices]
  peersky -. web search .-> ddg[DuckDuckGo]
  ddg -. finds .-> pages[Pages]
  pages -. read by .-> peersky
```

AI Chat is just a page. PeerSky runs the model for it, on this computer or on your other computers and phones in your AI mesh. Chats stay on your devices.

With web search on, the model decides when the web helps. DuckDuckGo gets your question and a few search words, your computer reads the pages it finds, and the answer cites them. Turn on a VPN so DuckDuckGo and the sites don't see your IP address.

With a voice and a picture model from Settings > AI / LLMs, you can talk to it in voice mode, speak a message instead of typing, have answers read aloud, and ask it to draw. That runs on your devices too.

Agents are helpers you make for a job you come back to, like keeping a reading list. An agent keeps its instructions, reads the notes, files and links you give it, and can search the web, read pages, read and write your P2PMD notes and open tabs. It asks before it changes anything, with the whole change on screen, and it runs on your own devices only. Share one as an invite; it never carries memory, notes, files or chats. Its messages have what AI Chat's own have under them, Copy, Edit, Retry and Read aloud, and you can talk with it in voice mode. Retry asks it for a better answer, with what it found the first time.

On the desktop, a chat can work in a folder on your computer: name it in a message or choose it with the folder button, and PeerSky asks you first. It reads the folder's text files, and asks again before it makes, changes or removes one, with the change on screen. A removed file goes to the Trash.

Docs: https://github.com/p2plabsxyz/peersky-browser/blob/main/docs/LLM.md

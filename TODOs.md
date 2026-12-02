TODOs:
- Migrate sources to a single list of sources (CSV) and use Jev to score/curate them for each newsletter. So, each scraped article in the db will have title, content and a relevance score (0-100) per newsletter. Something like `relevanceFor_ai`, `relevanceFor_marketer` and `relevanceFor_founder`. This way I will have a clean ingestion pipeline and it will be scalable as I add more newsletters. This should be the schedule going forward:
    - 10:00 Scrape all sources and persist them in the db with url, title and content
    - 11:00 Query all articles from the db that do not have a score, call the Jev API and give them all a score
    - 12:00 Per newsletter query the articles db sorted by relevance score for that particular newsletter and limit to 10, and send the email
- Add PostHog recording
- When updating subscription it should give visual feedback
- Send a reminder 24h after signup to confirm (if not done already)
- All emails should send a plain-text alternative
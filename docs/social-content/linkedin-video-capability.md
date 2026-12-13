# LinkedIn video capability boundary

This lane adds a non-executing adapter contract for LinkedIn's Videos API. It
validates owner identity, `w_member_social` or `w_organization_social` evidence,
and the initialize/finalize request shapes without accepting an access token or
calling LinkedIn.

LinkedIn's current Videos API uses `POST /rest/videos?action=initializeUpload`
and `POST /rest/videos?action=finalizeUpload`, with versioned API headers and
multipart upload part ETags. The source-of-truth specification is LinkedIn's
[Videos API documentation](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/videos-api).

The implementation deliberately keeps runtime execution disabled. A later lane
must separately verify the author permission receipt and owner match, attach an
eligible completed MP4, and obtain explicit authority before any token use,
upload, scheduling, or publication.

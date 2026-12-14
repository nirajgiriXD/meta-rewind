# Writes the fake exports in tests/fixtures. Every name, message and number is made up.
# Meta's JSON files store text as UTF-8 bytes read as Latin-1 ("CafÃ©"), so the files
# here do the same, to test that the app repairs it. Run: python tests/fixtures/make.py
import json, os
HERE = os.path.dirname(os.path.abspath(__file__))
def moji(s): return s.encode('utf-8').decode('latin-1')
def put(rel, data):
    path = os.path.join(HERE, rel)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'w', encoding='ascii', newline='\n') as f:
        json.dump(data, f, ensure_ascii=True, indent=1)
DAY = 1765584000  # 2025-12-13 00:00 UTC, in seconds
def ms(day, hour): return (DAY + day * 86400 + hour * 3600) * 1000

# ---- Facebook, JSON format
fb = 'facebook-sam-json'
put(f'{fb}/personal_information/profile_information/profile_information.json',
    {'profile_v2': {'name': {'full_name': 'Sam Owner', 'first_name': 'Sam', 'last_name': 'Owner'}, 'current_city': {'name': moji('Pokhara, Nepal')}}})
put(f'{fb}/your_facebook_activity/messages/inbox/aliceexample_1001/message_1.json', {
    'participants': [{'name': 'Alice Example'}, {'name': 'Sam Owner'}],
    'messages': [  # newest first, like Meta writes them
        {'sender_name': 'Alice Example', 'timestamp_ms': ms(1, 10), 'content': moji('Alice reacted ❤ to your message'), 'is_geoblocked_for_viewer': False},
        {'sender_name': 'Sam Owner', 'timestamp_ms': ms(1, 9), 'content': 'See you at the lake', 'reactions': [{'reaction': moji('❤'), 'actor': 'Alice Example'}]},
        {'sender_name': 'Alice Example', 'timestamp_ms': ms(0, 20), 'photos': [{'uri': 'your_facebook_activity/messages/inbox/aliceexample_1001/photos/lake.jpg', 'creation_timestamp': ms(0, 20) // 1000}]},
        {'sender_name': 'Alice Example', 'timestamp_ms': ms(0, 19), 'content': moji('Café tomorrow? ☕')},
    ],
    'title': 'Alice Example', 'is_still_participant': True, 'thread_path': 'inbox/aliceexample_1001', 'magic_words': []})
put(f'{fb}/your_facebook_activity/messages/inbox/weekendplans_1002/message_1.json', {
    'participants': [{'name': 'Alice Example'}, {'name': 'Bob Sample'}, {'name': 'Sam Owner'}],
    'messages': [
        {'sender_name': 'Bob Sample', 'timestamp_ms': ms(2, 8), 'content': 'Bob named the group Weekend Plans.'},
        {'sender_name': 'Bob Sample', 'timestamp_ms': ms(2, 7), 'content': 'Who is driving?'},
    ],
    'title': 'Weekend Plans', 'is_still_participant': True, 'thread_path': 'inbox/weekendplans_1002'})
put(f'{fb}/your_facebook_activity/posts/your_posts__check_ins__photos_and_videos_1.json', [
    {'timestamp': ms(0, 12) // 1000, 'title': 'Sam Owner updated his status.', 'data': [{'post': moji('Hello from Pokhara 🏔')}]},
    {'timestamp': ms(1, 15) // 1000, 'title': 'Sam Owner added a new photo.',
     'attachments': [{'data': [{'media': {'uri': 'your_facebook_activity/posts/media/sunset.jpg', 'creation_timestamp': ms(1, 15) // 1000, 'description': 'Sunset over Phewa'}}]}]},
])
put(f'{fb}/connections/friends/your_friends.json', {'friends_v2': [
    {'name': 'Alice Example', 'timestamp': ms(-365, 12) // 1000},
    {'name': 'Bob Sample', 'timestamp': ms(1, 12) // 1000},
]})

# ---- Messenger encrypted chats (their own JSON format, files at the top level, plain UTF-8 text)
me = 'messenger-sam'
put(f'{me}/AliceExample_1.json', {
    'participants': ['Sam Owner', 'Alice Example'], 'threadName': 'Alice Example_1',
    'messages': [
        {'isUnsent': False, 'media': [], 'reactions': [], 'senderName': 'Alice Example', 'text': 'Café tomorrow? ☕', 'timestamp': ms(0, 19), 'type': 'text'},
        {'isUnsent': False, 'media': [], 'reactions': [{'actor': 'Sam Owner', 'reaction': '👍'}], 'senderName': 'Alice Example', 'text': 'Moved to the new app', 'timestamp': ms(3, 11), 'type': 'text'},
    ]})
put(f'{me}/BobSample_2.json', {
    'participants': ['Sam Owner', 'Bob Sample'], 'threadName': 'Bob Sample_2',
    'messages': [
        {'isUnsent': False, 'media': [{'uri': './media/map.png'}], 'reactions': [], 'senderName': 'Bob Sample', 'text': '', 'timestamp': ms(3, 14), 'type': 'media'},
        {'isUnsent': True, 'media': [], 'reactions': [], 'senderName': 'Sam Owner', 'text': '', 'timestamp': ms(3, 15), 'type': 'text'},
    ]})

# ---- Instagram, JSON format
ig = 'instagram-sam-json'
put(f'{ig}/personal_information/personal_information/personal_information.json', {'profile_user': [{
    'media_map_data': {'Profile Photo': {'uri': 'media/profile/me.jpg', 'creation_timestamp': ms(-30, 9) // 1000}},
    'string_map_data': {'Name': {'href': '', 'value': 'Sam Owner', 'timestamp': 0}, 'Username': {'href': '', 'value': 'samowner', 'timestamp': 0}},
}]})
put(f'{ig}/your_instagram_activity/messages/inbox/caratest_2001/message_1.json', {
    'participants': [{'name': 'Cara Test'}, {'name': 'Sam Owner'}],
    'messages': [
        {'sender_name': 'Sam Owner', 'timestamp_ms': ms(1, 22), 'content': 'Loved your photo', 'reactions': [{'reaction': moji('😂'), 'actor': 'Cara Test'}]},
        {'sender_name': 'Cara Test', 'timestamp_ms': ms(1, 23), 'content': moji('Reacted 😂 to your message')},
    ][::-1],
    'title': 'Cara Test', 'thread_path': 'inbox/caratest_2001'})
put(f'{ig}/connections/followers_and_following/followers_1.json', [
    {'title': '', 'media_list_data': [], 'string_list_data': [{'href': 'https://www.instagram.com/caratest', 'value': 'caratest', 'timestamp': ms(-10, 12) // 1000}]},
])
put(f'{ig}/your_instagram_activity/content/posts_1.json', [
    {'media': [{'uri': 'media/posts/202512/peak.jpg', 'creation_timestamp': ms(0, 18) // 1000, 'title': moji('Annapurna views #trip')}]},
])
print('fixtures written')

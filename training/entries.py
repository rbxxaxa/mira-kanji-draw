# Everything the network can tell apart, in its order: the kanji, then kana and the like.
import os, json
D=os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','docs'); E=[e for f in ('kanji','kana') for e in json.load(open(os.path.join(D,f+'.json'),encoding='utf8'))]

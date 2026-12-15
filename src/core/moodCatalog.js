// Unicode/CLDR face names; original pixel drawings are generated locally.
export const MOODS = [
 ['happy','开心','😀','dot','smile'],['calm','平静','😐','dot','flat'],['sad','难过','😢','sad','frown','tear'],['angry','烦躁','😠','angry','frown'],['tired','疲惫','😴','sleep','open','zzz'],
 ['grin','灿烂','😁','happy','teeth'],['laugh','大笑','😆','closed','open'],['sweat','苦笑','😅','happy','smile','sweat'],['joy','喜极而泣','😂','happy','open','tears'],['rofl','笑翻了','🤣','closed','teeth','tilt'],
 ['smile','微笑','🙂','dot','smallSmile'],['upside','倒脸','🙃','dot','smallSmile','upside'],['wink','眨眼','😉','wink','smile'],['blush','害羞','😊','happy','smallSmile','blush'],['angel','天使','😇','happy','smile','halo'],
 ['hearts','被爱包围','🥰','happy','smallSmile','hearts'],['heart-eyes','心动','😍','heart','smile'],['star','惊喜','🤩','star','teeth'],['kiss','飞吻','😘','wink','kiss','heart'],['kissing','亲亲','😗','dot','kiss'],
 ['relieved','释然','😌','sleep','smallSmile'],['shy','羞涩亲亲','😚','closed','kiss','blush'],['teary','含泪微笑','🥲','happy','smallSmile','tear'],['yum','好吃','😋','happy','tongue'],['tongue','吐舌','😛','dot','tongue'],
 ['wink-tongue','调皮','😜','wink','tongue'],['crazy','古灵精怪','🤪','wide','tongue'],['squint-tongue','淘气','😝','closed','tongue'],['money','发财','🤑','dollar','tongue'],['hug','拥抱','🤗','happy','smile','hands'],
 ['cover-mouth','偷笑','🤭','happy','flat','hand'],['gasp','惊讶捂嘴','🫢','wide','open','hand'],['peek','偷看','🫣','peek','open','hand'],['quiet','嘘','🤫','dot','open','finger'],['think','思考','🤔','raised','flat','chin'],
 ['salute','敬礼','🫡','dot','flat','salute'],['zip','保密','🤐','dot','zip'],['skeptical','疑惑','🤨','raised','frown'],['no-mouth','无言','😶','dot','none'],['smirk','得意','😏','side','smallSmile'],
 ['unamused','不悦','😒','side','flat'],['roll-eyes','无奈','🙄','up','flat'],['grimace','尴尬','😬','dot','teeth'],['sigh','叹气','😮‍💨','sleep','open','breath'],['lying','心虚','🤥','dot','flat','nose'],
 ['sleepy','困倦','😪','sleep','open','drop'],['drool','馋了','🤤','sleep','smallSmile','drool'],['mask','戴口罩','😷','dot','mask'],['sick','不舒服','🤒','sad','flat','thermometer'],['bandage','受伤','🤕','sad','frown','bandage'],
 ['hot','热晕了','🥵','sad','tongue','sweat'],['cold','冻住了','🥶','wide','teeth','icicle'],['dizzy','晕乎乎','🥴','uneven','zigzag'],['shocked','震惊','😱','wide','open','hands']
].map(([id,label,emoji,eyes,mouth,decor=''])=>({id,label,emoji,eyes,mouth,decor}))

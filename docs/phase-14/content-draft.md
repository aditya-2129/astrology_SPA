# Phase 14 | Draft texts for the public pages

Written 26 December 2026 with the [plan](implementation-plan.md). **All of it is a draft.** AI wrote both languages. No person has read the Hindi, and no lawyer has read anything. Nothing here is approved or published.

- Words in [brackets] are gaps. Only the owner, a lawyer or a tax adviser can fill them ([who](implementation-plan.md#8-facts-that-only-you-or-a-lawyer-can-give)). A page with a gap can't be published for real customers.
- English stands before the dot (·) or in the first paragraph, Hindi after it.
- The order notice and the account notice are not repeated here. Their drafts stand in `packages/checkout/src/notice.ts` and `packages/accounts/src/notice.ts`, and Phase 14 moves them without changing a word.

## 1. Start page

- **Heading:** What tradition reads about money in your birth chart · आपकी जन्म कुंडली में पैसों के बारे में परंपरा क्या कहती है
- **Under it:** The Dhan Yog report explains it in plain words, and names the old text behind every point. · धन योग रिपोर्ट इसे आसान शब्दों में समझाती है, और हर बात के पीछे का पुराना ग्रंथ बताती है।
- **Buttons:** See the report / Read the sample · रिपोर्ट देखें / नमूना पढ़ें
- **Section:** How it works · यह कैसे काम करता है
- **Step:** Give the birth details: Date, time and town, and your name and mobile number. No account needed. · जन्म की जानकारी दें: तारीख, समय और शहर, और आपका नाम और मोबाइल नंबर। अकाउंट ज़रूरी नहीं।
- **Step:** The chart is calculated: Then software compares it with rules from old texts. · कुंडली की गणना होती है: फिर सॉफ्टवेयर उसे पुराने ग्रंथों के नियमों से मिलाता है।
- **Step:** Read it or keep the PDF: In English or Hindi, on your own order page. · पढ़ें या PDF रखें: हिन्दी या अंग्रेज़ी में, आपके अपने ऑर्डर पेज पर।
- **Section:** Every point shows where it comes from · हर बात के साथ उसका आधार लिखा है
- **Text:** You see the place in your chart and the verse. Where the old texts disagree, the report says so. Where our rules find too little, it says that too. · हर बात के साथ लिखा होता है कि वह कुंडली में कहाँ से आई है और किस श्लोक पर टिकी है। जहाँ पुराने ग्रंथों में मतभेद है, रिपोर्ट वह भी बताती है। जहाँ हमारे नियमों से कहने लायक बहुत कम निकलता है, वह भी लिखा होता है।
- **Label of the example:** From the sample, with made-up birth details · नमूने से, बनावटी जन्म जानकारी के साथ
- **Example:** Your house of work has more than thirty points in the traditional point count (Ashtakavarga). A classical text counts this as much and says that such a house prospers. · आपके कर्म के भाव को पारंपरिक अंक गणना (अष्टकवर्ग) में तीस से अधिक अंक मिले हैं। एक शास्त्रीय ग्रंथ इसे अधिक मानता है और कहता है कि ऐसा भाव फलता है।
- **Its place in the chart:** Ascendant: Cancer; Aries: 32 points · लग्न: कर्क; मेष: 32 अंक
- **Its source:** Brihat Parashara Hora Shastra 72.3-7 · बृहत् पाराशर होरा शास्त्र 72.3-7
- **Section:** Our first report · हमारी पहली रिपोर्ट
- **Text:** We begin with one report and finish it properly before the next one comes. · हम एक रिपोर्ट से शुरू करते हैं, और अगली से पहले इसे ठीक से पूरा करते हैं।
- **Card:** Wealth combinations, work and income, keeping money, home, and your planetary periods. · धन के योग, काम और आय, धन की बचत, घर, और आपकी दशाएँ।
- **Fact on the card:** 9 to 13 pages in our tests · हमारी जाँच में 9 से 13 पेज
- **Fact on the card:** English or Hindi · हिन्दी या अंग्रेज़ी
- **Fact on the card:** Birth time needed · जन्म का समय ज़रूरी
- **Section:** What you should know first · पहले यह जान लें
- **Text:** Astrology is a traditional belief system, not a proven science. The report does not promise money or any other result, and it is not financial, medical or legal advice. · ज्योतिष एक पारंपरिक मान्यता है, प्रमाणित विज्ञान नहीं। रिपोर्ट धन या किसी अन्य परिणाम का वादा नहीं करती, और यह वित्तीय, चिकित्सीय या कानूनी सलाह नहीं है।
- **Text:** It is prepared by software. Its wording was written and checked by AI. No astrologer has reviewed it. · इसे सॉफ्टवेयर तैयार करता है। इसके वाक्य AI ने लिखे और जाँचे हैं। किसी ज्योतिषी ने इसकी समीक्षा नहीं की है।

The example is a real sentence of the made-up sample report. The words of the birth chart that visitors can press are those of Phase 13.

## 2. Dhan Yog page

- **Heading:** Dhan Yog report · धन योग रिपोर्ट
- **Under it:** What classical texts say about money in your birth chart, in plain words. · आपकी जन्म कुंडली में पैसों के बारे में शास्त्रीय ग्रंथ क्या कहते हैं, आसान शब्दों में।
- **Without a price:** You can't order yet. We have not opened orders. · आप अभी ऑर्डर नहीं कर सकते। हमने ऑर्डर लेना शुरू नहीं किया है।
- **Button, once orders are open:** Order your report · अपनी रिपोर्ट ऑर्डर करें
- **Beside it:** No account or password needed. · अकाउंट या पासवर्ड ज़रूरी नहीं।
- **Disclaimer, right beside the offer:** the two texts under "What you should know first" on the start page.
- **Under the picture of the sample:** The birth details and the calculation are made up. · जन्म की जानकारी और गणना, दोनों बनावटी हैं।
- **Description of a picture:** Cover: Your Dhan Yog report · मुखपृष्ठ: आपकी धन योग रिपोर्ट
- **Description of a picture:** “In short”: the summary · “संक्षेप में”: सारांश
- **Description of a picture:** The birth chart with its tables · जन्म कुंडली और उसकी तालिकाएँ
- **Section:** What is inside · रिपोर्ट में क्या है
- **Entry:** In short: Which signs help and which need care, counted openly. · संक्षेप में: कौन-से संकेत सहायक हैं और किन पर ध्यान देना है। इनकी गिनती भी दिखती है।
- **Entry:** Your chart at a glance: The chart, the planets and your money houses. · आपकी कुंडली एक झलक में: कुंडली, ग्रह और धन से जुड़े आपके भाव।
- **Entry:** Wealth combinations: Which of 14 traditional combinations your chart has. It may have none. · धन के योग: 14 पारंपरिक योगों में से कौन-से आपकी कुंडली में हैं। हो सकता है कि एक भी न हो।
- **Entry:** Strengths and points for care: About you, learning and fortune. · खूबियाँ और ध्यान देने की बातें: खुद आपके, आपकी पढ़ाई और भाग्य के बारे में।
- **Entry:** Money, work and home: Keeping money, work and income, home and vehicles. · धन, काम और घर: धन की बचत, काम और आय, घर और वाहन।
- **Entry:** Your planetary periods: The periods that touch the next five years, with their approximate months. No events are predicted. · आपकी दशाएँ: अगले पाँच वर्षों से जुड़ी दशाएँ, उनके लगभग महीनों के साथ। किसी घटना की भविष्यवाणी नहीं।
- **Entry:** Traditional practices: Optional, the same for everyone, and nothing to buy. · पारंपरिक अभ्यास: करना आपकी मर्ज़ी पर है। ये सबके लिए एक जैसे हैं, और इनके लिए कुछ खरीदना नहीं पड़ता।
- **Entry:** Sources: The verse behind each point, and how the report was made. · स्रोत: हर बात के पीछे का श्लोक, और रिपोर्ट कैसे बनी।
- **Section:** What we need from you · हमें आपसे क्या चाहिए
- **Entry:** Date and town of birth: Any town. If it is not in our list, choose the nearest larger one. · जन्म की तारीख और शहर: कोई भी शहर। सूची में न मिले तो पास का बड़ा शहर चुनें।
- **Entry:** Time of birth: Within an hour at most. Without a time we can't prepare this report, and we never guess. · जन्म का समय: उसमें एक घंटे से ज़्यादा की चूक न हो। समय के बिना यह रिपोर्ट नहीं बन सकती, और हम अंदाज़ा नहीं लगाते।
- **Entry:** Age and consent: The person must be 18 or older, and must agree if it is not you. · उम्र और सहमति: व्यक्ति 18 साल या उससे बड़ा हो। अगर वह आप नहीं हैं, तो उसकी सहमति ज़रूरी है।
- **Section:** What it does not tell you · यह क्या नहीं बताती
- **Entry:** An amount of money, or the date of an event. · कोई धनराशि, या किसी घटना की तारीख।
- **Entry:** Whether to take a job, start a business or where to put your money. · नौकरी करें या व्यवसाय, या पैसा कहाँ लगाएँ।
- **Entry:** How to arrange your home (Vastu). · घर की व्यवस्था कैसी हो (वास्तु)।
- **Section:** How you get it · रिपोर्ट आपको कैसे मिलती है
- **Text:** On your own order page, to read or to download as a PDF. The page opens in the browser you ordered with, for 30 days, so save the PDF. We don't promise a time yet, because we have not measured it with real orders. · आपके अपने ऑर्डर पेज पर, पढ़ने या PDF डाउनलोड करने के लिए। यह पेज उसी ब्राउज़र में 30 दिन तक खुलता है जिससे आपने ऑर्डर किया, इसलिए PDF सहेज लें। हम अभी कोई समय नहीं बताते, क्योंकि असली ऑर्डर के साथ हमने इसे नापा नहीं है।

**I don't know the exact birth time. Can I order?**
If you know it within an hour, often yes. The form checks whether that is enough. Without any time we can't prepare this report.

**मुझे जन्म का सही समय नहीं पता। क्या फिर भी ऑर्डर हो सकता है?**
अगर समय में एक घंटे से ज़्यादा की चूक नहीं है, तो अक्सर हाँ। फ़ॉर्म जाँचता है कि इतना काफ़ी है या नहीं। समय बिल्कुल न पता हो तो यह रिपोर्ट नहीं बन सकती।

**Does it say when I will get money?**
No. It names no amounts and no dates of events. It says what old texts link with your chart.

**क्या रिपोर्ट बताती है कि मुझे पैसा कब मिलेगा?**
नहीं। इसमें न कोई रकम है, न किसी घटना की तारीख। यह बताती है कि पुराने ग्रंथ आपकी कुंडली को किससे जोड़ते हैं।

**Who writes the report?**
Software puts it together from texts that AI wrote and checked. No astrologer has reviewed it.

**रिपोर्ट कौन लिखता है?**
सॉफ्टवेयर इसे उन पाठों से बनाता है जिन्हें AI ने लिखा और जाँचा है। किसी ज्योतिषी ने इसकी समीक्षा नहीं की है।

**What happens to my birth details?**
We keep them encrypted and use them for this order. We plan to delete them [180] days after the order is finished.

**मेरी जन्म की जानकारी का क्या होता है?**
हम इसे एन्क्रिप्ट करके रखते हैं और इसी ऑर्डर के लिए इस्तेमाल करते हैं। हमारी योजना इसे ऑर्डर पूरा होने के [180] दिन बाद मिटा देने की है।

## 3. Questions and answers

The start page shows the first three questions, the Dhan Yog page all four of its own ([section 2](#2-dhan-yog-page)). This page shows those four and the ones below.

**Do I need an account?**
No. You order with your name and mobile number. [Once accounts are open: an account is optional and only helps you find your orders again.]

**क्या अकाउंट ज़रूरी है?**
नहीं। ऑर्डर के लिए आपका नाम और मोबाइल नंबर काफ़ी है। [अकाउंट शुरू होने पर: अकाउंट बनाना ज़रूरी नहीं है। इससे सिर्फ़ आपके ऑर्डर दोबारा ढूँढने में मदद मिलती है।]

**Can I order for someone else?**
Yes, if the person is 18 or older and agreed that you share their details.

**क्या किसी और के लिए ऑर्डर हो सकता है?**
हाँ, अगर उनकी उम्र 18 साल या उससे ज़्यादा है और उन्होंने अपनी जानकारी देने की सहमति आपको दी है।

**Which language is the report in?**
English or Hindi. You choose when you order. It can differ from the language of this website.

**रिपोर्ट किस भाषा में होती है?**
हिन्दी या अंग्रेज़ी। आप ऑर्डर करते समय चुनते हैं। यह इस वेबसाइट की भाषा से अलग हो सकती है।

**What if my chart has none of the wealth combinations?**
Then the report says so. It does not mean that you will have no money. The report also looks at other places in the chart.

**अगर मेरी कुंडली में कोई धन योग न हो तो?**
तो रिपोर्ट यह साफ़ बताती है। इसका मतलब यह नहीं कि आपके पास धन नहीं होगा। रिपोर्ट कुंडली की दूसरी जगहों को भी देखती है।

**Should I make money decisions from it?**
No. It describes a tradition. For money, law or health, ask someone qualified in that field.

**क्या मैं इसके आधार पर पैसों के फ़ैसले लूँ?**
नहीं। यह एक परंपरा का वर्णन है। पैसे, कानून या सेहत के लिए उस क्षेत्र के योग्य व्यक्ति से पूछें।

**Do I have to buy anything after the report?**
No. The practices it names are optional, and nothing has to be bought for them.

**क्या रिपोर्ट के बाद कुछ और खरीदना पड़ता है?**
नहीं। इसमें बताए अभ्यास आपकी इच्छा पर हैं, और उनके लिए कुछ खरीदना ज़रूरी नहीं है।

**How do I pay?**
[Payments are not open. This answer is written when they are.]

**भुगतान कैसे करें?**
[भुगतान अभी शुरू नहीं हुआ है। यह जवाब तब लिखा जाएगा।]

## 4. Contact and support

**Title:** Contact · संपर्क

Write to us about an order, your details or a mistake in a report. Please give your order number. Never send us a password, a card number or a sign-in code.

ऑर्डर, अपनी जानकारी या रिपोर्ट की किसी गलती के बारे में हमें लिखें। कृपया अपना ऑर्डर नंबर बताएँ। पासवर्ड, कार्ड नंबर या साइन इन का कोड कभी न भेजें।

- Email · ईमेल: [support email]
- Phone · फ़ोन: [phone number, with hours]
- Business · संचालक: [legal name]
- Address · पता: [full postal address]

**If you have a complaint · अगर आपकी कोई शिकायत है**

Grievance officer: [name, job title, email, phone]. We confirm your complaint within [48 hours] and answer within [one month].

शिकायत अधिकारी: [नाम, पद, ईमेल, फ़ोन]। हम आपकी शिकायत मिलने की पुष्टि [48 घंटे] में करते हैं और [एक महीने] में जवाब देते हैं।

## 5. How you get your report

**Title:** How you get your report · रिपोर्ट कैसे मिलती है

**On your order page.** After ordering you see your order page. The report appears there, to read or to download as a PDF.

**आपके ऑर्डर पेज पर।** ऑर्डर के बाद आपको अपना ऑर्डर पेज दिखता है। रिपोर्ट वहीं आती है, पढ़ने या PDF डाउनलोड करने के लिए।

**In the same browser, for 30 days.** The page opens in the browser you ordered with. Save the PDF, and keep your order number. [After the 30 days: whether and how you can still get the report.] [Once accounts are open: within these 30 days, in the same browser, you can add the order to an account with the same number.]

**उसी ब्राउज़र में, 30 दिन तक।** यह पेज उसी ब्राउज़र में खुलता है जिससे आपने ऑर्डर किया। PDF सहेज लें और ऑर्डर नंबर सँभालकर रखें। [अकाउंट शुरू होने पर: इन 30 दिनों में, उसी ब्राउज़र में, आप ऑर्डर को उसी नंबर वाले अकाउंट में जोड़ सकते हैं।]

**How long it takes.** We don't promise a time yet. [After tests with real orders: the measured time.] Your order page shows what is happening.

**कितना समय लगता है।** हम अभी कोई समय नहीं बताते। [असली ऑर्डर की जाँच के बाद: नापा गया समय।] आपका ऑर्डर पेज दिखाता है कि काम कहाँ तक पहुँचा है।

**If we can't make it.** If the birth time is not certain enough, we tell you before you order. If something fails later, your order page says so. [What happens with the payment.]

**अगर रिपोर्ट न बन पाए।** अगर जन्म का समय पर्याप्त पक्का नहीं है, तो हम ऑर्डर से पहले बता देते हैं। बाद में कुछ गड़बड़ हो, तो आपका ऑर्डर पेज बताता है। [भुगतान का क्या होगा।]

**No copies by post, email or WhatsApp.** We send nothing by post. Email and WhatsApp copies are not available yet.

**डाक से कुछ नहीं भेजा जाता।** ईमेल और WhatsApp पर कॉपी अभी उपलब्ध नहीं है।

## 6. Privacy

**Title:** Privacy · निजता

**Who is responsible.** ArthaVeda, run by [legal name and address]. Questions about your details: [name or role, email].

**ज़िम्मेदार कौन है।** ArthaVeda, संचालक: [कानूनी नाम और पता]। आपकी जानकारी से जुड़े सवाल: [नाम या पद, ईमेल]।

**What we collect.** For an order: your name and mobile number, [your email only if you ask for a copy, once this is possible,] and the name, date, time and place of birth of the person the report is about, and how they are related to you. For an account: your mobile number, when you signed in, and a short name for each browser. If you sign in by WhatsApp, a service of Meta, also the WhatsApp user ID. Against misuse: a coded form of your internet address, for [a short time].

**हम क्या लेते हैं।** ऑर्डर के लिए: आपका नाम और मोबाइल नंबर, [ईमेल, सिर्फ़ तब जब आप कॉपी माँगें (यह सुविधा शुरू होने के बाद),] और जिस व्यक्ति के बारे में रिपोर्ट है, उनका नाम, जन्म की तारीख, समय और स्थान, और उनसे आपका रिश्ता। अकाउंट के लिए: आपका मोबाइल नंबर, आपने कब साइन इन किया, और हर ब्राउज़र का एक छोटा नाम। अगर आप Meta की सेवा WhatsApp से साइन इन करते हैं, तो WhatsApp की यूज़र ID भी। दुरुपयोग रोकने के लिए: आपके इंटरनेट पते का कोड में बदला रूप, [थोड़े समय] तक।

**Why.** To prepare the report, bring it to you and help you. We do not use these details for advertising and we do not sell them.

**किसलिए।** रिपोर्ट तैयार करने, आप तक पहुँचाने और आपकी मदद करने के लिए। हम इस जानकारी का इस्तेमाल विज्ञापन के लिए नहीं करते और इसे बेचते नहीं हैं।

**Who else handles them.** Our hosting provider stores them, encrypted, in [Singapore: confirm before launch]. [List the calculation and messaging services, and what each receives, before they are switched on.]

**और किसके पास जाती है।** हमारी होस्टिंग कंपनी इसे एन्क्रिप्ट करके [सिंगापुर: शुरू करने से पहले पक्का करें] में रखती है। [गणना और संदेश भेजने वाली सेवाओं के नाम, और किसे क्या मिलता है, उन्हें चालू करने से पहले यहाँ लिखें।]

**How long.** Contact details, birth details and the report: [180] days after the order is finished, at the latest [210] days after you ordered. The order record without them: [12] months. A record of your choices: [3 years]. An account: until you delete it, or [24] months after your last sign-in.

**कब तक।** संपर्क की जानकारी, जन्म की जानकारी और रिपोर्ट: ऑर्डर पूरा होने के [180] दिन बाद तक, पर किसी भी हाल में ऑर्डर देने के [210] दिन बाद से ज़्यादा नहीं। इनके बिना ऑर्डर का रिकॉर्ड: [12] महीने। आपने जो चुना, उसका रिकॉर्ड: [3 साल]। अकाउंट: जब तक आप उसे डिलीट न करें, या आखिरी साइन इन के [24] महीने बाद तक।

**Cookies.** We use only cookies that the website needs: your language, your order and your sign-in. No advertising and no trackers from other companies.

**कुकी।** हम सिर्फ़ वही कुकी रखते हैं जो वेबसाइट चलाने के लिए चाहिए: आपकी भाषा, आपका ऑर्डर और आपका साइन इन। न विज्ञापन, न दूसरी कंपनियों के ट्रैकर।

**Your rights.** You may ask to see, correct or delete your details, and take back your agreement: [support contact]. You may also complain to the Data Protection Board of India [confirm wording and link].

**आपके अधिकार।** आप अपनी जानकारी देखने, ठीक कराने या मिटाने को कह सकते हैं, और अपनी सहमति वापस ले सकते हैं: [सहायता संपर्क]। आप भारत के डेटा संरक्षण बोर्ड से शिकायत भी कर सकते हैं [शब्द और लिंक पक्के करें]।

**Changes.** If this page changes, the new version stands here. [How customers are told of a change.]

**बदलाव।** इस पेज पर इसका संस्करण और तारीख लिखी है। [ग्राहकों को बदलाव कैसे बताया जाएगा।]

## 7. Your consent

**Title:** Your consent · आपकी सहमति

**What you agree to.** Before you order, you read a short notice and tick a box yourself. It is never ticked for you. Your order keeps the version that you saw.

**आप किस बात की सहमति देते हैं।** ऑर्डर से पहले आप एक छोटी सूचना पढ़ते हैं और खुद एक बॉक्स पर टिक (✓) लगाते हैं। यह टिक पहले से लगा नहीं होता। आपके ऑर्डर के साथ वही संस्करण रखा जाता है जो आपने देखा।

**Optional choices.** Where the order form asks about WhatsApp, email or saving the birth details, each choice is separate and optional. The order works without them.

**जो आपकी मर्ज़ी पर है।** WhatsApp, ईमेल और जन्म की जानकारी सहेजना अलग-अलग हैं और आपकी मर्ज़ी पर हैं। ऑर्डर इनके बिना भी होता है।

**For another person.** They must be 18 or older and must have agreed.

**किसी और के लिए।** उनकी उम्र 18 साल या उससे ज़्यादा हो और उन्होंने सहमति दी हो।

**Taking it back.** Before work starts, cancel on your order page. Later, write to [support contact]. [What is deleted then, and what the law makes us keep.]

**सहमति वापस लेना।** काम शुरू होने से पहले अपने ऑर्डर पेज पर ऑर्डर रद्द करें। बाद में यहाँ लिखें: [सहायता संपर्क]। [तब क्या मिटाया जाता है, और कानून के कारण क्या रखना पड़ता है।]

**The notices in full.** This page shows the present order notice and account notice, word for word, with their version names.

**पूरी सूचनाएँ।** यह पेज ऑर्डर और अकाउंट की मौजूदा सूचनाएँ शब्दशः दिखाता है, उनके संस्करण के नाम के साथ।

## 8. Cancelling and refunds

**Title:** Cancelling and refunds · ऑर्डर रद्द करना और रिफ़ंड

**Before work starts** you can cancel on your order page. Your contact and birth details are then deleted.

**काम शुरू होने से पहले** आप अपने ऑर्डर पेज पर ऑर्डर रद्द कर सकते हैं। तब आपकी संपर्क और जन्म की जानकारी मिटा दी जाती है।

**After work has started** [cancelling is no longer possible, because the report is made for one person: a lawyer has to confirm this].

**काम शुरू होने के बाद** [ऑर्डर रद्द नहीं हो सकता, क्योंकि रिपोर्ट एक ही व्यक्ति के लिए बनती है: वकील को इसकी पुष्टि करनी है]।

**If the report is missing, damaged or wrong by our fault** [we correct it free of charge, or pay the money back within ... days].

**अगर रिपोर्ट न मिले, खराब हो या हमारी गलती से गलत हो** [हम उसे बिना पैसे लिए ठीक करते हैं, या ... दिन में पैसे लौटाते हैं]।

**If you gave a wrong birth detail** [what we do: owner decides].

**अगर आपने जन्म की गलत जानकारी दी** [हम क्या करते हैं: मालिक तय करेंगे]।

**How the money comes back** [payments are not open yet].

**पैसे कैसे लौटते हैं** [भुगतान अभी शुरू नहीं हुआ है]।

## 9. Terms

**Title:** Terms · शर्तें

**What you buy.** One report for one person, made from the birth details you give, to read on the website and as a PDF.

**आप क्या खरीदते हैं।** एक व्यक्ति के लिए एक रिपोर्ट, जो आपकी दी हुई जन्म जानकारी से बनती है, वेबसाइट पर पढ़ने और PDF के रूप में।

**What it is.** A description of what traditional texts say. Not a proven science, no promise of a result, no financial, medical or legal advice. Software prepares it, AI wrote and checked the wording, and no astrologer has reviewed it.

**यह क्या है।** पारंपरिक ग्रंथ क्या कहते हैं, इसका वर्णन। यह प्रमाणित विज्ञान नहीं है, इसमें किसी परिणाम का वादा नहीं है, और यह वित्तीय, चिकित्सीय या कानूनी सलाह नहीं है। इसे सॉफ्टवेयर तैयार करता है, वाक्य AI ने लिखे और जाँचे हैं, और किसी ज्योतिषी ने इसकी समीक्षा नहीं की है।

**Your part.** Give correct details, be 18 or older, and order for another person only with their agreement.

**आपकी ज़िम्मेदारी।** सही जानकारी दें, आपकी उम्र 18 साल या उससे ज़्यादा हो, और किसी और के लिए सिर्फ़ उनकी सहमति से ऑर्डर करें।

**Use of the report.** For you and the person it is about. [Copying, selling on: lawyer.]

**रिपोर्ट का इस्तेमाल।** आपके लिए और उस व्यक्ति के लिए जिसके बारे में यह है। [नकल करना, आगे बेचना: वकील।]

**Price and tax.** [Total price with all taxes, once it is decided.]

**कीमत और टैक्स।** [सभी टैक्स के साथ कुल कीमत, तय होने के बाद।]

**Liability, law and court.** [Lawyer. Nothing here is drafted by us on purpose.]

**ज़िम्मेदारी, कानून और अदालत।** [वकील। यहाँ हमने जानबूझकर कुछ नहीं लिखा है।]

## 10. How our reports are made

**Title:** How our reports are made · हमारी रिपोर्ट कैसे बनती है

**The chart.** We calculate it from date, time and place of birth, with the sidereal zodiac and the Lahiri value, a common choice in India.

**कुंडली।** हम इसे जन्म की तारीख, समय और स्थान से निकालते हैं, निरयन राशिचक्र और लाहिरी अयनांश के साथ, जो भारत में प्रचलित है।

**The rules.** Software compares the chart with a fixed list of rules. Each rule names the verse it rests on. If two old texts disagree, the report says so.

**नियम।** सॉफ्टवेयर कुंडली को नियमों की एक तय सूची से मिलाता है। हर नियम उस श्लोक का नाम बताता है जिस पर वह टिका है। दो पुराने ग्रंथों में मतभेद हो, तो रिपोर्ट यह बताती है।

**The words.** AI wrote them and AI checked them. No astrologer has reviewed them. We say this openly because you should know it before you order.

**शब्द।** इन्हें AI ने लिखा और AI ने ही जाँचा है। किसी ज्योतिषी ने इनकी समीक्षा नहीं की है। हम यह खुलकर बताते हैं, क्योंकि ऑर्डर से पहले आपको यह पता होना चाहिए।

**What we leave out.** Amounts of money, dates of events, health, and fear. Where our rules find too little, the report says that we can say little.

**हम क्या नहीं लिखते।** धनराशि, घटनाओं की तारीख, सेहत, और डराने वाली बातें। जहाँ हमारे नियमों से बहुत कम निकलता है, रिपोर्ट कहती है कि इस बारे में हम कम ही कह सकते हैं।

## 11. Titles and descriptions for search engines

- **Start:** ArthaVeda: what tradition reads about money in your birth chart · ArthaVeda: आपकी जन्म कुंडली में पैसों के बारे में परंपरा क्या कहती है
- **Dhan Yog:** Dhan Yog report from your birth chart | ArthaVeda · आपकी जन्म कुंडली से धन योग रिपोर्ट | ArthaVeda
- **Description, Dhan Yog:** What classical texts say about money in your birth chart, in plain words and with sources. In English or Hindi, as a PDF. No promise of results. · शास्त्रीय ग्रंथ आपकी जन्म कुंडली में धन के बारे में क्या कहते हैं, आसान शब्दों में और स्रोतों के साथ। हिन्दी या अंग्रेज़ी में, PDF के रूप में। किसी परिणाम का वादा नहीं।
- The other pages use their title and their first sentence.

#!/usr/bin/env bash
# Normalise the media/ cassettes to "Artist - Title.m4a".
#
# The server shows a media/ file as "Artist — Title" when its name has a
# " - " in it (lib/catalog.ts titleFromFilename), and the dropdown lists files
# in filename order, so this also groups the catalog by artist.
#
# Run it INSIDE the media directory:
#     cd ~/jukebox/media && bash rename-media.sh
#
# Safe to run twice: every move is `mv -n` (never overwrites) and is skipped
# when the source is already gone. Nothing is deleted — duplicate downloads go
# to _duplicates/ and the one non-music file to _not-music/ (subdirectories
# are ignored by the catalog scan). Delete those folders yourself once you have
# checked them.
#
# For Bollywood tracks the "artist" is the singer, with the film in brackets.
# Three attributions are best guesses from the bare filename — see the CHECK
# lines; rename by hand if I got them wrong.

set -u

mv_() {
  local from="$1" to="$2"
  if [ ! -e "$from" ]; then
    echo "skip   (gone)   $from"
    return
  fi
  if [ -e "$to" ]; then
    echo "skip   (exists) $to"
    return
  fi
  mv -n -- "$from" "$to" && echo "moved  $to"
}

mkdir -p _duplicates _not-music

# ── singles / indie ───────────────────────────────────────────────────────
mv_ "Aadat_-_JAL_Farhan_Goher_Shazi.m4a"                        "Jal - Aadat.m4a"
mv_ "Aankhon_Se_Batana.m4a"                                      "Dikshant - Aankhon Se Batana.m4a"
mv_ "BAARISHEIN_Studio_Anuv_Jain.m4a"                            "Anuv Jain - Baarishein.m4a"
mv_ "Are_Ruk_Ja_Re_Bande_Full_Song_-_Indian_Ocean.m4a"           "Indian Ocean - Are Ruk Ja Re Bande.m4a"
mv_ "Garaj_Baras_-_Junoon_Daur-e-Junoon.m4a"                     "Junoon - Garaj Baras.m4a"
mv_ "Kasoor_Acoustic_-_Prateek_Kuhad_Official_Lyric_Video.m4a"   "Prateek Kuhad - Kasoor (Acoustic).m4a"
mv_ "Saansein.m4a"                                               "Prateek Kuhad - Saansein.m4a"
mv_ "Tum_Jab_Paas.m4a"                                           "Prateek Kuhad - Tum Jab Paas.m4a"
mv_ "Tune_Kaha.m4a"                                              "Prateek Kuhad - Tune Kaha.m4a"
mv_ "Raeth_-_Bhulado_2010_Heartbreak_Song_Sad_Hindi_Song.m4a"    "Raeth - Bhula Do.m4a"
mv_ "Vilen_-_Ravan_Official_Video.m4a"                           "Vilen - Ravan.m4a"
mv_ "Gajendra_Verma_-_Tune_Mere_Jaana_Kabhi_Nahi_Jaana_I_Emptiness_Gajendra_Verma_Songs_Sonotek_Music.m4a" \
                                                                 "Gajendra Verma - Emptiness (Tune Mere Jaana).m4a"
mv_ "Elvis_Presley_-_Can_t_Help_Falling_In_Love_Official_Audio.m4a" \
                                                                 "Elvis Presley - Can't Help Falling in Love.m4a"
mv_ "500_Miles_-_Inside_Llewyn_Davis.m4a"                        "Justin Timberlake, Carey Mulligan & Stark Sands - Five Hundred Miles (Inside Llewyn Davis).m4a"

# CHECK: two different songs share each of these titles; picked the indie one
# that fits the rest of this library. Aditya Rikhari (2023) for Aankhon Mein,
# Vishal Mishra (2024) for Pahadon Mein — the other candidates were Orio Das /
# Kaash and Salman Elahi.
mv_ "Aankhon_Mein.m4a"                                           "Aditya Rikhari - Aankhon Mein.m4a"
mv_ "Pahadon_Mein.m4a"                                           "Vishal Mishra - Pahadon Mein.m4a"

# ── The Local Train ───────────────────────────────────────────────────────
mv_ "The_Local_Train_-_Aaftaab_Official_Audio.m4a"               "The Local Train - Aaftaab.m4a"
mv_ "The_Local_Train_-_Aakhri_Salaam_Official_Audio.m4a"         "The Local Train - Aakhri Salaam.m4a"
mv_ "The_Local_Train_-_Aalas_Ka_Pedh_-_Choo_Lo_Official_Audio.m4a" "The Local Train - Choo Lo.m4a"   # song: Choo Lo, album: Aalas Ka Pedh
mv_ "The_Local_Train_-_Aaoge_Tum_Kabhi_Official.m4a"             "The Local Train - Aaoge Tum Kabhi.m4a"
mv_ "Aoge_Tum_Kabhi_-_The_Local_Train_Live_in_Hard_Rock_Cafe_Kolkata.m4a" \
                                                                 "The Local Train - Aaoge Tum Kabhi (Live at Hard Rock Cafe Kolkata).m4a"
mv_ "The_Local_Train_-_Bandey_Official.m4a"                      "The Local Train - Bandey.m4a"
mv_ "The_Local_Train_-_Dil_Mere_Official.m4a"                    "The Local Train - Dil Mere.m4a"
mv_ "The_Local_Train_-_Dilnawaz_Official.m4a"                    "The Local Train - Dilnawaz.m4a"
mv_ "The_Local_Train_-_Kaisey_Jiyun_Official.m4a"                "The Local Train - Kaisey Jiyun.m4a"
mv_ "The_Local_Train_-_Khudi_Official.m4a"                       "The Local Train - Khudi.m4a"
mv_ "The_Local_Train_-_Mere_Yaar_Official_Audio.m4a"             "The Local Train - Mere Yaar.m4a"
mv_ "The_Local_Train_-_Mizaaj_Official.m4a"                      "The Local Train - Mizaaj.m4a"

# ── film songs: singer, then (film) ───────────────────────────────────────
mv_ "Aao_Na_Official_Audio_Song_Haider_Vishal_Dadlani_Shahid_Kapoor_Shraddha_Kapoor.m4a" \
                                                                 "Vishal Dadlani - Aao Na (Haider).m4a"
mv_ "Aazaadiyan_-_Udaan_2010_-_Awesome_Song_-_Must_Watch_-_HQ.m4a" \
                                                                 "Amit Trivedi - Aazaadiyan (Udaan).m4a"
mv_ "Dev_D_-_Nayan_Tarse_with_lyrics.m4a"                        "Amit Trivedi - Nayan Tarse (Dev.D).m4a"
mv_ "Emosanal_Attyachaar_-_Rock_Version.m4a"                     "Bony Chakravarthy - Emosanal Attyachaar (Rock Version, Dev.D).m4a"
mv_ "Manjha_Amit_Trivedi_Unplugged_Version_Kai_Po_Che_Best_of_Mtv_Unplugged.m4a" \
                                                                 "Amit Trivedi - Manjha (MTV Unplugged, Kai Po Che).m4a"
mv_ "Pashmina_-_Full_Song_Fitoor_Aditya_Roy_Kapur_Katrina_Kaif_Amit_Trivedi.m4a" \
                                                                 "Amit Trivedi - Pashmina (Fitoor).m4a"
mv_ "Yeh_Fitoor_Mera_-_Full_Song_Fitoor_Arijit_Singh_Aditya_Roy_Kapur_Katrina_Kaif_Amit_Trivedi.m4a" \
                                                                 "Arijit Singh - Yeh Fitoor Mera (Fitoor).m4a"
mv_ "Ud-daa_Punjab_-_Full_Video_Udta_Punjab_Vishal_Dadlani_Amit_Trivedi_Shahid_Kapoor.m4a" \
                                                                 "Vishal Dadlani & Amit Trivedi - Ud-daa Punjab (Udta Punjab).m4a"
mv_ "Rock_On_Title_Video_Song_Arjun_Rampal_Farhan_Akhtar_Prachi_Desai_Purab_Kohli_Koel_Puri.m4a" \
                                                                 "Farhan Akhtar - Rock On!! (Title Track).m4a"
mv_ "Socha_Hai_Full_Song_Rock_On.m4a"                            "Farhan Akhtar - Socha Hai (Rock On!!).m4a"
mv_ "The_Rock_Song_-_Manjunath_-_Full_Audio_-_K.K_-_2014.m4a"    "KK - The Rock Song (Manjunath).m4a"
mv_ "Yeh_Hai_meri_Kahani_Full_Song_Zinda.m4a"                    "Strings - Yeh Hai Meri Kahani (Zinda).m4a"

# ── covers, mashups, live sets ────────────────────────────────────────────
mv_ "Bulleya_-_Rock_Version_Cover_Vikaas_Shankar_Ae_Dil_He_Mushkil_Pritam_Amit_Mishra.m4a" \
                                                                 "Vikaas Shankar - Bulleya (Rock Cover).m4a"
mv_ "Channa_Mereya_Kabira_Unplugged_Mashup_SAMARTH_SWARUP.m4a"   "Samarth Swarup - Channa Mereya x Kabira (Unplugged Mashup).m4a"
mv_ "Gazab_Ka_Hai_Din_Rock_Version_Qayamat_Se_Qayamat_Tak_-_Sifar_Hindi_Rock.m4a" \
                                                                 "Sifar - Gazab Ka Hai Din (Rock Version).m4a"
mv_ "Zara_Si_Hard_Rock_Cover_Xplicit_Official_Video_HD.m4a"      "Xplicit - Zara Si (Hard Rock Cover).m4a"
mv_ "TRAP_plan_B_Fitoor_Bollywood_Beyond_2017.m4a"               "The Radical Array Project - Fitoor (Live, Bollywood & Beyond 2017).m4a"
mv_ "Best_Of_Arijit_Singh_Arijit_Singh_MTV_Unplugged_Arijit_Singh_Songs_Arijit_Live_Performance.m4a" \
                                                                 "Arijit Singh - MTV Unplugged (Best Of).m4a"

# ── duplicates: same song already kept above; parked, not deleted ─────────
mv_ "Nayan_Tarse_Dev_D_full_video--HQ.m4a"                       "_duplicates/Amit Trivedi - Nayan Tarse (Dev.D) [video rip].m4a"
mv_ "Yeh_Fitoor_Mera_-_Full_Video_Fitoor_Aditya_Roy_Kapur_Katrina_Kaif_Arijit_Singh_Amit_Trivedi.m4a" \
                                                                 "_duplicates/Arijit Singh - Yeh Fitoor Mera (Fitoor) [video rip].m4a"

# ── not music ─────────────────────────────────────────────────────────────
mv_ "Startling_findings_in_Pew_survey_on_religion_tolerance_nationalism_and_segregation_in_India.m4a" \
                                                                 "_not-music/Startling findings in Pew survey on religion tolerance nationalism and segregation in India.m4a"

echo
echo "left as-is (anything not in the list above):"
ls -1 | grep -v ' - ' | grep -v '^_' || true
